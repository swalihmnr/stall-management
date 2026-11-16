import { useState, useEffect, useCallback } from 'react';
import { db, migrateFromLocalStorageIfNeeded } from '../db';
import type { Sale, Expense, StockEntry, AppSettings } from '../types';

export function toDateString(date: Date): string {
  return date.toISOString().split('T')[0];
}

export function todayStr(): string {
  return toDateString(new Date());
}

export function generateId(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function useStore() {
  const [sales, setSales] = useState<Sale[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [stock, setStock] = useState<StockEntry[]>([]);
  const [isInitialized, setIsInitialized] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  // Settings
  const [settings, setSettings] = useState<AppSettings>({
    id: 'app_settings',
    shopName: 'Chicken Stall',
    shopLogo: '🐓',
    storageFolderName: '',
    stallDetailsConfigured: false,
    dismissedSetupAdvice: false,
    backupEmail: '',
    backupEmailEnabled: false,
  });

  // Online / offline listeners
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // ── Load from IndexedDB & Migrate ──────────────────────────────────────────
  const refreshFromDB = useCallback(async () => {
    try {
      const [sList, eList, stList, appSettings] = await Promise.all([
        db.sales.orderBy('createdAt').reverse().toArray(),
        db.expenses.orderBy('createdAt').reverse().toArray(),
        db.stock.orderBy('createdAt').reverse().toArray(),
        db.settings.get('app_settings'),
      ]);

      setSales(sList);
      setExpenses(eList);
      setStock(stList);
      if (appSettings) {
        setSettings(prev => ({ ...prev, ...appSettings }));
      }
    } catch (err) {
      console.error('Failed to load records from IndexedDB:', err);
    }
  }, []);

  useEffect(() => {
    async function init() {
      await migrateFromLocalStorageIfNeeded();
      await refreshFromDB();
      setIsInitialized(true);
    }
    init();
  }, [refreshFromDB]);

  const today = todayStr();

  // ── Sales ──────────────────────────────────────────────────────────────────
  const addSale = async (sale: Omit<Sale, 'id' | 'date' | 'createdAt'>) => {
    const newSale: Sale = {
      ...sale,
      id: generateId(),
      date: today,
      createdAt: Date.now(),
      synced: true,
    };

    setSales(prev => [newSale, ...prev]);

    try {
      await db.sales.put(newSale);
    } catch (err) {
      console.error('Failed to save sale to IndexedDB:', err);
    }
  };

  const deleteSale = async (id: string) => {
    setSales(prev => prev.filter(s => s.id !== id));
    try {
      await db.sales.delete(id);
    } catch (err) {
      console.error('Failed to delete sale from IndexedDB:', err);
    }
  };

  const todaySales = sales.filter(s => s.date === today);
  const totalSalesToday = todaySales.reduce((sum, s) => sum + s.totalAmount, 0);

  // ── Expenses ───────────────────────────────────────────────────────────────
  const addExpense = async (expense: Omit<Expense, 'id' | 'date' | 'createdAt'>) => {
    const newExpense: Expense = {
      ...expense,
      id: generateId(),
      date: today,
      createdAt: Date.now(),
      synced: true,
    };

    setExpenses(prev => [newExpense, ...prev]);

    try {
      await db.expenses.put(newExpense);
    } catch (err) {
      console.error('Failed to save expense to IndexedDB:', err);
    }
  };

  const deleteExpense = async (id: string) => {
    setExpenses(prev => prev.filter(e => e.id !== id));
    try {
      await db.expenses.delete(id);
    } catch (err) {
      console.error('Failed to delete expense from IndexedDB:', err);
    }
  };

  const todayExpenses = expenses.filter(e => e.date === today);
  const totalExpensesToday = todayExpenses.reduce((sum, e) => sum + e.amount, 0);

  // ── Stock ──────────────────────────────────────────────────────────────────
  const upsertStock = async (entry: Omit<StockEntry, 'id' | 'createdAt'>) => {
    const existing = stock.find(s => s.date === entry.date);
    const updatedEntry: StockEntry = {
      ...entry,
      id: existing?.id || generateId(),
      createdAt: existing?.createdAt || Date.now(),
      synced: true,
    };

    setStock(prev => {
      const idx = prev.findIndex(s => s.date === entry.date);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = updatedEntry;
        return next;
      }
      return [updatedEntry, ...prev];
    });

    try {
      await db.stock.put(updatedEntry);
    } catch (err) {
      console.error('Failed to save stock to IndexedDB:', err);
    }
  };

  const todayStock = stock.find(s => s.date === today);
  const soldToday = todaySales.reduce((sum, s) => sum + s.weight, 0);
  const totalPiecesSoldToday = todaySales.reduce((sum, s) => sum + (s.pieces || 0), 0);
  const openingStock = todayStock?.openingStock ?? 0;
  const purchased = todayStock?.purchased ?? 0;
  const openingQty = todayStock?.openingQty ?? 0;
  const purchasedQty = todayStock?.purchasedQty ?? 0;
  const remainingStock = openingStock + purchased - soldToday;
  const todayPricePerKg = todayStock?.pricePerKg ?? 0;

  // Average kg per piece
  const totalKgStock = openingQty + purchasedQty > 0
    ? (openingStock + purchased) / (openingQty + purchasedQty)
    : 0;
  const soldQtyEst = totalKgStock > 0 ? Math.round(soldToday / totalKgStock) : 0;
  const remainingQty = Math.max(
    0,
    openingQty + purchasedQty - (totalPiecesSoldToday > 0 ? Math.max(totalPiecesSoldToday, soldQtyEst) : soldQtyEst)
  );

  // Last 7 days price history
  const priceHistory = stock
    .filter(s => s.pricePerKg > 0)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 7)
    .map(s => ({ date: s.date, price: s.pricePerKg }));

  // Price trend
  const sortedPriced = [...priceHistory].sort((a, b) => b.date.localeCompare(a.date));
  const priceTrend: 'up' | 'down' | 'same' | 'new' =
    sortedPriced.length < 2 ? 'new'
    : sortedPriced[0].price > sortedPriced[1].price ? 'up'
    : sortedPriced[0].price < sortedPriced[1].price ? 'down'
    : 'same';

  // Profit
  const profitToday = totalSalesToday - totalExpensesToday;

  // ── Export / Import / Clear ────────────────────────────────────────────────
  const exportData = async () => {
    const data = JSON.stringify(
      {
        version: 2,
        app: 'chicken-stall-web',
        exportedAt: new Date().toISOString(),
        sales,
        expenses,
        stock,
        settings,
      },
      null,
      2
    );
    const blob = new Blob([data], { type: 'application/json' });
    const filename = `chicken_stall_backup_${today}.json`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const importData = (file: File): Promise<{ salesCount: number; expensesCount: number; stockCount: number }> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const content = e.target?.result as string;
          const parsed = JSON.parse(content);

          if (!parsed || (typeof parsed !== 'object')) {
            throw new Error('Invalid backup file format');
          }

          const importedSales: Sale[] = Array.isArray(parsed.sales) ? parsed.sales : [];
          const importedExpenses: Expense[] = Array.isArray(parsed.expenses) ? parsed.expenses : [];
          const importedStock: StockEntry[] = Array.isArray(parsed.stock) ? parsed.stock : [];

          for (const s of importedSales) {
            if (!s.id || typeof s.totalAmount !== 'number') {
              throw new Error('Corrupted sale record in backup file');
            }
          }
          for (const exp of importedExpenses) {
            if (!exp.id || typeof exp.amount !== 'number') {
              throw new Error('Corrupted expense record in backup file');
            }
          }

          await db.transaction('rw', db.sales, db.expenses, db.stock, async () => {
            if (importedSales.length > 0) await db.sales.bulkPut(importedSales);
            if (importedExpenses.length > 0) await db.expenses.bulkPut(importedExpenses);
            if (importedStock.length > 0) await db.stock.bulkPut(importedStock);
          });

          await refreshFromDB();
          resolve({
            salesCount: importedSales.length,
            expensesCount: importedExpenses.length,
            stockCount: importedStock.length,
          });
        } catch (err: any) {
          reject(new Error(err?.message || 'Failed to import backup file'));
        }
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsText(file);
    });
  };

  const clearAllData = async () => {
    try {
      await db.transaction('rw', db.sales, db.expenses, db.stock, async () => {
        await db.sales.clear();
        await db.expenses.clear();
        await db.stock.clear();
      });
      setSales([]);
      setExpenses([]);
      setStock([]);
    } catch (err) {
      console.error('Failed to clear database:', err);
    }
  };

  // ── Settings & Shop Profile ───────────────────────────────────────────────
  const updateShopProfile = async (shopName: string, shopLogo: string) => {
    const updated: AppSettings = {
      ...settings,
      shopName: shopName.trim() || 'Chicken Stall',
      shopLogo: shopLogo || '🐓',
    };
    setSettings(updated);
    try {
      await db.settings.put(updated);
    } catch (err) {
      console.error('Failed to save shop profile:', err);
    }
  };

  const setStorageFolder = async (folderName: string) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('stall_details_configured', 'true');
    }
    const updated: AppSettings = {
      ...settings,
      storageFolderName: folderName,
      stallDetailsConfigured: true,
      dismissedSetupAdvice: true,
    };
    setSettings(updated);
    try {
      await db.settings.put(updated);
    } catch (err) {
      console.error('Failed to save storage folder:', err);
    }
  };

  const dismissSetupAdvice = async () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('stall_details_configured', 'true');
    }
    const updated: AppSettings = {
      ...settings,
      stallDetailsConfigured: true,
      dismissedSetupAdvice: true,
    };
    setSettings(updated);
    try {
      await db.settings.put(updated);
    } catch (err) {
      console.error('Failed to dismiss setup advice:', err);
    }
  };

  const pickStorageFolder = async (): Promise<{ success: boolean; folderName?: string; error?: string }> => {
    try {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const isIOS = /iPhone|iPad|iPod/i.test(ua);
      const isAndroid = /Android/i.test(ua);
      const isMobile = isIOS || isAndroid;

      if (!isMobile && typeof window !== 'undefined' && 'showDirectoryPicker' in window) {
        const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
        const name = dirHandle.name || 'Selected Folder';
        await setStorageFolder(name);
        return { success: true, folderName: name };
      } else {
        let platformLabel: string;
        if (isIOS) {
          platformLabel = 'Safari App Storage (IndexedDB) — use Export Backup to save to Files';
        } else if (isAndroid) {
          platformLabel = 'Chrome App Storage (IndexedDB) — use Export Backup to save to Downloads';
        } else {
          platformLabel = 'Browser App Storage (IndexedDB)';
        }
        await setStorageFolder(platformLabel);
        return { success: true, folderName: platformLabel };
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return { success: false, error: 'Folder selection was cancelled.' };
      }
      return { success: false, error: err.message || 'Could not select folder' };
    }
  };

  return {
    // raw
    sales, expenses, stock, isInitialized,
    // today filters
    today, todaySales, todayExpenses, todayStock,
    // today computed kg
    totalSalesToday, totalExpensesToday, profitToday,
    soldToday, openingStock, purchased, remainingStock,
    // today computed qty (pieces)
    openingQty, purchasedQty, soldQtyEst, remainingQty, totalPiecesSoldToday,
    // price
    todayPricePerKg, priceHistory, priceTrend,
    // connectivity
    isOnline,
    // settings & shop customization
    settings,
    shopName: settings.shopName || 'Chicken Stall',
    shopLogo: settings.shopLogo || '🐓',
    storageFolderName: settings.storageFolderName || '',
    dismissedSetupAdvice: Boolean(settings.dismissedSetupAdvice),
    stallDetailsConfigured: Boolean(settings.stallDetailsConfigured),
    updateShopProfile,
    setStorageFolder,
    dismissSetupAdvice,
    pickStorageFolder,
    // actions
    addSale, deleteSale,
    addExpense, deleteExpense,
    upsertStock,
    exportData, importData, clearAllData,
  };
}
