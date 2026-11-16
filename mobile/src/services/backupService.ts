import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { getAllSales, importSalesBatch } from '../database/saleRepo';
import { getAllExpenses, importExpensesBatch } from '../database/expenseRepo';
import { getAllStock, importStockBatch } from '../database/stockRepo';
import { getAppSettings, saveAppSettings } from '../database/settingsRepo';
import { validateBackupPayload } from '../../../shared/src/validation';
import { AppData } from '../../../shared/src/types';

export interface BackupResult {
  success: boolean;
  message: string;
  recordCount?: {
    sales: number;
    expenses: number;
    stock: number;
  };
}

/**
 * Exports all local SQLite data into a standardized JSON backup file
 * and prompts the Android share sheet to save it to device storage / Google Drive / WhatsApp.
 */
export async function exportDatabaseBackup(): Promise<BackupResult> {
  try {
    const [sales, expenses, stock, settings] = await Promise.all([
      getAllSales(),
      getAllExpenses(),
      getAllStock(),
      getAppSettings(),
    ]);

    const backupData: AppData = {
      sales,
      expenses,
      stock,
      settings,
      lastUpdated: Date.now(),
    };

    const dateStr = new Date().toISOString().slice(0, 10);
    const fileName = `chicken_stall_backup_${dateStr}.json`;
    const filePath = `${FileSystem.documentDirectory}${fileName}`;

    await FileSystem.writeAsStringAsync(filePath, JSON.stringify(backupData, null, 2), {
      encoding: FileSystem.EncodingType.UTF8,
    });

    const isAvailable = await Sharing.isAvailableAsync();
    if (isAvailable) {
      await Sharing.shareAsync(filePath, {
        mimeType: 'application/json',
        dialogTitle: 'Save Chicken Stall Backup',
        UTI: 'public.json',
      });
    }

    const now = new Date().toLocaleString('en-IN');
    await saveAppSettings({
      lastBackupTime: now,
      lastBackupStatus: 'success',
      lastBackupMessage: `Exported ${sales.length} sales, ${expenses.length} expenses, ${stock.length} stock entries`,
    });

    return {
      success: true,
      message: `Backup saved successfully (${sales.length} sales, ${expenses.length} expenses, ${stock.length} stock)`,
      recordCount: {
        sales: sales.length,
        expenses: expenses.length,
        stock: stock.length,
      },
    };
  } catch (err: any) {
    console.error('Backup export failed:', err);
    await saveAppSettings({
      lastBackupStatus: 'failed',
      lastBackupMessage: err.message || 'Export error',
    });
    return {
      success: false,
      message: err.message || 'Failed to export backup file',
    };
  }
}

/**
 * Lets the user pick a JSON backup file from Android device storage,
 * validates the structure, and safely imports records into SQLite.
 */
export async function importDatabaseBackup(): Promise<BackupResult> {
  try {
    const pickerResult = await DocumentPicker.getDocumentAsync({
      type: ['application/json', 'text/json', '*/*'],
      copyToCacheDirectory: true,
    });

    if (pickerResult.canceled || !pickerResult.assets || pickerResult.assets.length === 0) {
      return { success: false, message: 'Backup selection was cancelled' };
    }

    const asset = pickerResult.assets[0];
    const fileContent = await FileSystem.readAsStringAsync(asset.uri, {
      encoding: FileSystem.EncodingType.UTF8,
    });

    let parsed: unknown;
    try {
      parsed = JSON.parse(fileContent);
    } catch {
      return { success: false, message: 'Invalid file format: Not a valid JSON file' };
    }

    const validation = validateBackupPayload(parsed);
    if (!validation.isValid || !validation.payload) {
      return {
        success: false,
        message: validation.error || 'The selected backup file is corrupt or invalid',
      };
    }

    const payload = validation.payload;

    // Perform database import
    await Promise.all([
      importSalesBatch(payload.sales),
      importExpensesBatch(payload.expenses),
      importStockBatch(payload.stock),
    ]);

    if (payload.settings?.shopName) {
      await saveAppSettings({
        shopName: payload.settings.shopName,
        shopLogo: payload.settings.shopLogo || '🐓',
      });
    }

    return {
      success: true,
      message: `Restored ${payload.sales.length} sales, ${payload.expenses.length} expenses, and ${payload.stock.length} stock records`,
      recordCount: {
        sales: payload.sales.length,
        expenses: payload.expenses.length,
        stock: payload.stock.length,
      },
    };
  } catch (err: any) {
    console.error('Backup import failed:', err);
    return {
      success: false,
      message: err.message || 'Failed to restore backup file',
    };
  }
}

