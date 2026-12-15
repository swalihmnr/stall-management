import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme, ThemeMode } from '../theme';
import { getAppSettings, getSetting, saveAppSettings, setSetting } from '../database/settingsRepo';
import { exportDatabaseBackup } from '../services/backupService';
import { syncService, SyncState } from '../services/syncService';
import { getAllSales, importSalesBatch } from '../database/saleRepo';
import { getAllExpenses, importExpensesBatch } from '../database/expenseRepo';
import { getAllStock, importStockBatch } from '../database/stockRepo';
import { clearAllLocalData } from '../database/resetRepo';
import { RestoreConfirmModal } from '../components/RestoreConfirmModal';
import { AppDialog, DialogType } from '../components/AppDialog';
import { validateBackupPayload } from '../../../shared/src/validation';
import { AppSettings, AppData, BackupHistoryItem } from '../../../shared/src/types';
import {
  getDefaultApiUrl,
  getResolvedApiUrl,
  getResolvedApiSecret,
  getSubscriptionApiUrl,
  testApiConnection,
  testSubscriptionConnection,
} from '../services/apiConfig';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';

const LOGO_OPTIONS = ['🐓', '🐔', '🍗', '🥩', '🏪', '🏬', '🔪', '🍳'];

function getFriendlyError(err: any, _url: string): string {
  const msg = err?.message || String(err);
  if (msg.includes('NoRouteToHostException')) {
    return 'Host unreachable (NoRouteToHostException).\n\nYour phone cannot reach this IP address. Please verify that your phone is connected to the same Wi-Fi router as your PC and check your PC\'s IP address.';
  }
  if (
    msg.includes('Network request failed') ||
    msg.includes('ConnectException') ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('Failed to connect') ||
    msg.includes('CLEARTEXT') ||
    msg.includes('UnknownServiceException')
  ) {
    return 'Unable to reach the cloud server.\n\nPlease check your Wi-Fi/internet connection or verify the backend server is running.';
  }
  return msg;
}

async function parseJsonSafe(res: Response): Promise<any> {
  const raw = await res.text();
  if (!raw || !raw.trim()) {
    throw new Error(`Backup server returned an empty response (HTTP ${res.status}).`);
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('<!') || trimmed.startsWith('<html')) {
    throw new Error('Server returned HTML instead of JSON. Check your backup server URL.');
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error(`Invalid JSON response from server (HTTP ${res.status}).`);
  }
}

export function SettingsScreen({ onNavigateTab }: { onNavigateTab?: (tab: string) => void } = {}) {
  const { colors, isDark, themeMode, setThemeMode } = useTheme();
  const [shopName, setShopName] = useState('');
  const [shopLogo, setShopLogo] = useState('🐓');
  const [apiUrl, setApiUrl] = useState(getDefaultApiUrl());
  const [subscriptionApiUrl, setSubscriptionApiUrl] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [settings, setSettings] = useState<AppSettings | null>(null);

  const [stats, setStats] = useState({ salesCount: 0, expensesCount: 0, stockCount: 0 });
  const [syncState, setSyncState] = useState<SyncState>(syncService.getState());
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Restore confirmation modal state
  const [pendingPayload, setPendingPayload] = useState<AppData | null>(null);
  const [pendingFileName, setPendingFileName] = useState('');
  const [showRestoreModal, setShowRestoreModal] = useState(false);

  // Advanced developer connection & opt-in private server sync toggle
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState(false);
  const [showAdvancedConnection, setShowAdvancedConnection] = useState(false);

  const isValidHttpUrl = (val: string) => /^https?:\/\/.+/i.test(val.trim());

  // Danger zone reset confirmation state
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  // ── Automatic Scheduled Email Backup State ──
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(false);
  const [backupEmail, setBackupEmail] = useState('');
  const [backupFreq, setBackupFreq] = useState<'daily' | 'weekly'>('daily');
  const [backupTime, setBackupTime] = useState('21:00');
  const [backupDayOfWeek, setBackupDayOfWeek] = useState(0); // 0 = Sunday
  const [backupTz, setBackupTz] = useState('Asia/Kolkata');
  const [backupFormat, setBackupFormat] = useState<'json' | 'zip'>('json');
  const [lastBackupTime, setLastBackupTime] = useState<string | null>(null);
  const [lastBackupStatus, setLastBackupStatus] = useState<string>('idle');
  const [lastBackupMessage, setLastBackupMessage] = useState<string>('');
  const [nextScheduledTime, setNextScheduledTime] = useState<string | null>(null);
  const [backupFolder, setBackupFolder] = useState('ChickenStallBackups');
  const [backupHistory, setBackupHistory] = useState<BackupHistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  const [isSavingAuto, setIsSavingAuto] = useState(false);
  const [isSendingNow, setIsSendingNow] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);

  // Standardized AppDialog state
  const [dialog, setDialog] = useState<{
    visible: boolean;
    type?: DialogType;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm?: () => void;
    onCancel?: () => void;
    isProcessing?: boolean;
  }>({ visible: false, title: '', message: '' });

  const showDialog = (
    title: string,
    message: string,
    type: DialogType = 'info',
    onConfirm?: () => void
  ) => {
    setDialog({
      visible: true,
      title,
      message,
      type,
      onConfirm: onConfirm
        ? () => {
            setDialog(prev => ({ ...prev, visible: false }));
            onConfirm();
          }
        : undefined,
    });
  };

  const closeDialog = () => setDialog(prev => ({ ...prev, visible: false }));

  const loadBackupHistoryFromServer = useCallback(async (customUrl?: string, customSecret?: string) => {
    try {
      const url = (customUrl ?? apiUrl).trim();
      if (!url || !isValidHttpUrl(url)) return;
      const sec = customSecret !== undefined ? customSecret : apiSecret;
      const endpoint = `${url.replace(/\/$/, '')}/api/backup/history`;
      const headers: Record<string, string> = {};
      if (sec) headers['x-api-secret'] = sec;

      const res = await fetch(endpoint, { headers });
      if (res.ok) {
        const data = await parseJsonSafe(res).catch(() => ({}));
        setBackupHistory(data.history || []);
      }
    } catch {
      // Offline or server down
    }
  }, [apiUrl, apiSecret]);

  const loadServerAutoBackupSettings = useCallback(async (customUrl?: string, customSecret?: string) => {
    try {
      const url = (customUrl ?? apiUrl).trim();
      if (!url || !isValidHttpUrl(url)) return;
      const sec = customSecret !== undefined ? customSecret : apiSecret;
      const endpoint = `${url.replace(/\/$/, '')}/api/backup/email-settings`;
      const headers: Record<string, string> = {};
      if (sec) headers['x-api-secret'] = sec;

      const res = await fetch(endpoint, { headers });
      if (res.ok) {
        const data = await parseJsonSafe(res).catch(() => null);
        if (!data) return;
        setAutoBackupEnabled(Boolean(data.enabled));
        setBackupEmail(data.recipientEmail || '');
        setBackupFreq(data.frequency || 'daily');
        setBackupTime(data.time || '21:00');
        setBackupDayOfWeek(data.dayOfWeek !== undefined ? data.dayOfWeek : 0);
        setBackupTz(data.timezone || 'Asia/Kolkata');
        setBackupFormat(data.format || 'json');
        if (data.folder) setBackupFolder(data.folder);
        setLastBackupTime(data.lastBackupTime || null);
        setLastBackupStatus(data.lastBackupStatus || 'idle');
        setLastBackupMessage(data.lastBackupMessage || '');
        setNextScheduledTime(data.nextScheduledTime || null);
      }
    } catch {
      // Offline or server unreachable
    }
  }, [apiUrl, apiSecret]);

  const loadSettingsAndStats = useCallback(async () => {
    try {
      const [appSettings, sales, expenses, stock] = await Promise.all([
        getAppSettings(),
        getAllSales(),
        getAllExpenses(),
        getAllStock(),
      ]);
      setSettings(appSettings);
      setShopName(appSettings.shopName || 'Chicken Stall');
      setShopLogo(appSettings.shopLogo || '🐓');
      const resolvedUrl = await getResolvedApiUrl();
      setApiUrl(resolvedUrl);
      const resolvedSubUrl = await getSubscriptionApiUrl();
      setSubscriptionApiUrl(resolvedSubUrl);
      const resolvedSecret = await getResolvedApiSecret();
      setApiSecret(resolvedSecret);
      const syncFlag = (await getSetting('cloudSyncEnabled', 'false')) === 'true';
      setCloudSyncEnabled(syncFlag);
      setStats({
        salesCount: sales.length,
        expensesCount: expenses.length,
        stockCount: stock.length,
      });

      const targetApiUrl = resolvedUrl;
      const targetApiSecret = resolvedSecret;
      if (syncFlag && isValidHttpUrl(targetApiUrl)) {
        loadServerAutoBackupSettings(targetApiUrl, targetApiSecret);
        loadBackupHistoryFromServer(targetApiUrl, targetApiSecret);
      }
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  }, [loadServerAutoBackupSettings, loadBackupHistoryFromServer]);

  useEffect(() => {
    loadSettingsAndStats();
    const unsub = syncService.subscribe((s) => setSyncState(s));
    return () => unsub();
  }, [loadSettingsAndStats]);

  const totalEntries = stats.salesCount + stats.expensesCount + stats.stockCount;

  const handleSaveShopProfile = async () => {
    try {
      await saveAppSettings({
        shopName: shopName.trim() || 'Chicken Stall',
        shopLogo: shopLogo.trim() || '🐓',
      });
      setFeedback('✓ Shop profile updated successfully!');
      setTimeout(() => setFeedback(null), 3000);
      await loadSettingsAndStats();
    } catch (err: any) {
      showDialog('Save Failed', err.message || 'Could not update shop profile', 'error');
    }
  };

  const handleTogglePrivateCloudSync = async (next: boolean) => {
    setCloudSyncEnabled(next);
    await setSetting('cloudSyncEnabled', next ? 'true' : 'false');
    await syncService.refreshPendingCount();
    if (next && isValidHttpUrl(apiUrl)) {
      loadServerAutoBackupSettings(apiUrl, apiSecret);
      loadBackupHistoryFromServer(apiUrl, apiSecret);
    }
  };

  const handleSaveCloudSettings = async () => {
    try {
      await saveAppSettings({
        apiUrl: apiUrl.trim(),
        subscriptionApiUrl: subscriptionApiUrl.trim(),
        apiSecret: apiSecret.trim(),
      });
      await syncService.refreshPendingCount();
      setFeedback('✓ Server connection settings saved!');
      setTimeout(() => setFeedback(null), 3000);
      await loadSettingsAndStats();
    } catch (err: any) {
      showDialog('Save Failed', err.message || 'Could not update sync settings', 'error');
    }
  };

  const handleTestSubscriptionConnection = async () => {
    setIsTestingConnection(true);
    try {
      const res = await testSubscriptionConnection(subscriptionApiUrl.trim());
      if (res.ok) {
        showDialog('License Server Online', `✓ ${res.message}\nTarget: ${res.url}`, 'success');
      } else {
        showDialog(
          'License Server Unreachable',
          `${res.message}\n\nTarget URL: ${res.url}\n\nNote: Render Free Plan services sleep after 15 minutes of inactivity and may take ~30s on the first ping.`,
          'error'
        );
      }
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTestingConnection(true);
    try {
      const res = await testApiConnection(apiUrl.trim());
      if (res.ok) {
        showDialog(
          'Connection Successful',
          `✓ ${res.message}\nServer Version: ${res.serverVersion || '1.0.0'}\nTarget: ${res.url}`,
          'success'
        );
      } else {
        showDialog(
          'Connection Failed',
          `${res.message}\n\nTarget URL: ${res.url}\n\nTroubleshooting Tip: Run "hostname -I" on your computer to check its current local Wi-Fi IP. Ensure your phone is connected to the same Wi-Fi router.`,
          'error'
        );
      }
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleSaveAutoBackupSettings = async () => {
    if (!isValidHttpUrl(apiUrl)) {
      showDialog(
        'Self-Hosted Server Required',
        'Automatic Email Backup requires a Private Cloud Server URL (http:// or https://). Use "Export Backup File (JSON)" above for offline local backups.',
        'warning'
      );
      return;
    }
    if (backupEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(backupEmail.trim())) {
      showDialog('Invalid Email', 'Please provide a valid recipient email address.', 'warning');
      return;
    }

    setIsSavingAuto(true);
    try {
      const endpoint = `${apiUrl.trim().replace(/\/$/, '')}/api/backup/email-settings`;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiSecret) headers['x-api-secret'] = apiSecret;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          enabled: autoBackupEnabled,
          recipientEmail: backupEmail.trim(),
          frequency: backupFreq,
          time: backupTime,
          dayOfWeek: backupDayOfWeek,
          timezone: backupTz,
          format: backupFormat,
          folder: backupFolder.trim() || 'ChickenStallBackups',
        }),
      });

      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data.error || 'Failed to save settings');

      if (data.settings?.nextScheduledTime) {
        setNextScheduledTime(data.settings.nextScheduledTime);
      }
      setFeedback('✓ Automatic email backup schedule saved!');
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      showDialog('Save Failed', getFriendlyError(err, apiUrl), 'error');
    } finally {
      setIsSavingAuto(false);
    }
  };

  const handleSendBackupNow = async () => {
    if (!isValidHttpUrl(apiUrl)) {
      showDialog(
        'Local-Only Mode Active',
        'No private backup server URL is configured.\n\nUse "Export Backup File (JSON)" above to save or share a full backup file directly from your phone.',
        'info'
      );
      return;
    }
    setIsSendingNow(true);
    try {
      // 1. Offline-first: flush pending SQLite sync queue first
      try {
        await syncService.syncNow();
      } catch (syncErr) {
        console.warn('Sync attempt before backup failed:', syncErr);
      }

      // 2. Trigger server backup
      const endpoint = `${apiUrl.trim().replace(/\/$/, '')}/api/backup/trigger`;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiSecret) headers['x-api-secret'] = apiSecret;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data.message || data.error || 'Backup trigger failed');

      showDialog('Backup Dispatched', data.message || 'Backup generated and sent successfully.', 'success');
      setLastBackupTime(new Date().toISOString());
      setLastBackupStatus(data.success ? 'success' : 'failed');
      loadBackupHistoryFromServer();
    } catch (err: any) {
      showDialog('Backup Failed', getFriendlyError(err, apiUrl), 'error');
    } finally {
      setIsSendingNow(false);
    }
  };

  const handleExportBackup = async () => {
    setIsExporting(true);
    try {
      const res = await exportDatabaseBackup();
      if (res.success) {
        setFeedback(res.message);
        setTimeout(() => setFeedback(null), 3500);
      } else {
        showDialog('Backup Export', res.message, 'warning');
      }
      await loadSettingsAndStats();
    } catch (err: any) {
      showDialog('Backup Failed', err.message || 'Could not export backup', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePickBackupFile = async () => {
    try {
      const pickerResult = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/json', '*/*'],
        copyToCacheDirectory: true,
      });

      if (pickerResult.canceled || !pickerResult.assets || pickerResult.assets.length === 0) {
        return;
      }

      const asset = pickerResult.assets[0];
      const fileContent = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });

      let parsed: unknown;
      try {
        parsed = JSON.parse(fileContent);
      } catch {
        showDialog('Invalid File', 'The selected file is not a valid JSON backup', 'error');
        return;
      }

      const validation = validateBackupPayload(parsed);
      if (!validation.isValid || !validation.payload) {
        showDialog(
          'Corrupted Backup',
          validation.error || 'The backup file is invalid or corrupted',
          'error'
        );
        return;
      }

      setPendingPayload(validation.payload);
      setPendingFileName(asset.name || 'backup.json');
      setShowRestoreModal(true);
    } catch (err: any) {
      showDialog('File Read Error', err.message || 'Could not read backup file', 'error');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingPayload) return;
    setIsImporting(true);
    setShowRestoreModal(false);

    try {
      await Promise.all([
        importSalesBatch(pendingPayload.sales),
        importExpensesBatch(pendingPayload.expenses),
        importStockBatch(pendingPayload.stock),
      ]);

      if (pendingPayload.settings?.shopName) {
        await saveAppSettings({
          shopName: pendingPayload.settings.shopName,
          shopLogo: pendingPayload.settings.shopLogo || '🐓',
        });
      }

      setFeedback(
        `✓ Restored ${pendingPayload.sales.length} sales, ${pendingPayload.expenses.length} expenses, and ${pendingPayload.stock.length} stock records!`
      );
      setTimeout(() => setFeedback(null), 4000);
      setPendingPayload(null);
      await loadSettingsAndStats();
    } catch (err: any) {
      showDialog('Restore Failed', err.message || 'Could not import records', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const handleExecuteResetAll = async () => {
    try {
      await clearAllLocalData();
      setShowResetConfirm(false);
      setFeedback('✓ All local transactions wiped successfully!');
      setTimeout(() => setFeedback(null), 3000);
      await loadSettingsAndStats();
    } catch (err: any) {
      showDialog('Reset Failed', err.message || 'Could not clear data', 'error');
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Page Header */}
      <View style={styles.pageHeader}>
        <View>
          <Text style={[styles.pageTitle, { color: colors.text }]}>Settings & Data</Text>
          <Text style={[styles.pageSubtitle, { color: colors.textMuted }]}>
            Configure stall profile, appearance & backups
          </Text>
        </View>
      </View>

      {/* Feedback Banner */}
      {feedback ? (
        <View
          style={[
            styles.feedbackBanner,
            { backgroundColor: colors.successBg, borderColor: colors.success },
          ]}
        >
          <MaterialCommunityIcons name="check-circle" size={16} color={colors.successLight} />
          <Text style={[styles.feedbackText, { color: colors.successLight }]}>
            {feedback}
          </Text>
        </View>
      ) : null}

      {/* 0. SaaS Subscription & License */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: isDark ? '#1e1b18' : '#fffaf5',
            borderColor: colors.primary,
            borderWidth: 1.5,
          },
        ]}
      >
        <View style={styles.cardHeader}>
          <MaterialCommunityIcons name="shield-check" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Subscription & License</Text>
            <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
              Manage stall SaaS tier, offline entitlements, and renewals
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.primary, marginTop: 10 }]}
          onPress={() => onNavigateTab && onNavigateTab('subscription')}
          activeOpacity={0.8}
        >
          <MaterialCommunityIcons name="credit-card-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
          <Text style={styles.saveBtnText}>Manage Subscription & Plans</Text>
        </TouchableOpacity>
      </View>

      {/* 1. Theme Mode Selector */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.cardHeader}>
          <MaterialCommunityIcons name="palette" size={18} color={colors.primary} />
          <Text style={[styles.cardTitle, { color: colors.text }]}>Theme Appearance</Text>
        </View>
        <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
          Choose your preferred theme mode for stall operations
        </Text>

        <View style={styles.themeSelectorRow}>
          {[
            { mode: 'dark' as ThemeMode, label: 'Dark', icon: 'weather-night' },
            { mode: 'light' as ThemeMode, label: 'Light', icon: 'white-balance-sunny' },
            { mode: 'system' as ThemeMode, label: 'System', icon: 'cellphone' },
          ].map((item) => {
            const isActive = themeMode === item.mode;
            return (
              <TouchableOpacity
                key={item.mode}
                style={[
                  styles.themePill,
                  {
                    backgroundColor: isActive ? colors.primary : colors.cardElevated,
                    borderColor: isActive ? colors.primaryDark : colors.border,
                  },
                ]}
                onPress={() => setThemeMode(item.mode)}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons
                  name={item.icon as any}
                  size={16}
                  color={isActive ? '#ffffff' : colors.textMuted}
                />
                <Text
                  style={[
                    styles.themePillText,
                    { color: isActive ? '#ffffff' : colors.text },
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* 2. Shop Identity */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.cardHeader}>
          <Text style={styles.shopLogoPreview}>{shopLogo}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Shop Identity</Text>
            <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
              Stall name and emblem displayed in headers
            </Text>
          </View>
        </View>

        <View style={{ marginBottom: 12, marginTop: 4 }}>
          <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
            Stall / Shop Name
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.inputBg,
                borderColor: colors.inputBorder,
                color: colors.text,
              },
            ]}
            value={shopName}
            onChangeText={setShopName}
            placeholder="e.g. Al-Madina Chicken Stall"
            placeholderTextColor={colors.textSubtle}
          />
        </View>

        <View style={{ marginBottom: 16 }}>
          <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
            Emblem Emoji
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.logoGrid}
          >
            {LOGO_OPTIONS.map((emoji) => {
              const isSelected = shopLogo === emoji;
              return (
                <TouchableOpacity
                  key={emoji}
                  style={[
                    styles.logoBtn,
                    {
                      backgroundColor: isSelected
                        ? isDark ? '#431407' : '#fff7ed'
                        : colors.cardElevated,
                      borderColor: isSelected ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => setShopLogo(emoji)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.logoBtnText}>{emoji}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.primary }]}
          onPress={handleSaveShopProfile}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons name="content-save" size={16} color="#ffffff" />
          <Text style={styles.saveBtnText}>Save Shop Profile</Text>
        </TouchableOpacity>
      </View>

      {/* 3. Local Storage Summary (SQLite) */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.sectionHeading, { color: colors.textMuted }]}>
          Device SQLite Storage Summary
        </Text>

        <View style={styles.statsGrid}>
          <View
            style={[
              styles.statBox,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.statNumber, { color: colors.success }]}>
              {stats.salesCount}
            </Text>
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>Sales</Text>
          </View>

          <View
            style={[
              styles.statBox,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.statNumber, { color: colors.danger }]}>
              {stats.expensesCount}
            </Text>
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>Expenses</Text>
          </View>

          <View
            style={[
              styles.statBox,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.statNumber, { color: colors.primary }]}>
              {stats.stockCount}
            </Text>
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>Stock Days</Text>
          </View>
        </View>

        <View style={styles.statsFooter}>
          <Text style={[styles.statsFooterText, { color: colors.textMuted }]}>
            {totalEntries} records saved in Android app-private storage
          </Text>
          <Text style={[styles.activeIndicator, { color: colors.success }]}>● Active</Text>
        </View>
      </View>

      {/* 4. Manual JSON Export & Restore */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.cardHeader}>
          <MaterialCommunityIcons name="database-arrow-down" size={20} color={colors.primary} />
          <Text style={[styles.cardTitle, { color: colors.text }]}>
            Backup & Restore (JSON)
          </Text>
        </View>
        <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
          Export a full offline backup or restore past sales and inventory
        </Text>

        <View style={styles.backupActions}>
          <TouchableOpacity
            style={[
              styles.backupBtn,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
            onPress={handleExportBackup}
            disabled={isExporting}
            activeOpacity={0.8}
          >
            {isExporting ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <>
                <MaterialCommunityIcons name="export-variant" size={18} color={colors.primary} />
                <Text style={[styles.backupBtnText, { color: colors.text }]}>
                  Export Backup File (JSON)
                </Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.backupBtn,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
            onPress={handlePickBackupFile}
            disabled={isImporting}
            activeOpacity={0.8}
          >
            {isImporting ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <>
                <MaterialCommunityIcons name="import" size={18} color={colors.success} />
                <Text style={[styles.backupBtnText, { color: colors.text }]}>
                  Restore from Backup JSON
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 5. Optional Self-Hosted Cloud Sync Toggle (Disabled by default on customer builds) */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={[styles.cardHeader, { justifyContent: 'space-between' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <MaterialCommunityIcons name="lan-connect" size={20} color={colors.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Private Self-Hosted Sync (Optional)
              </Text>
              <Text style={[styles.cardSubtitle, { color: colors.textMuted, marginBottom: 0 }]}>
                {cloudSyncEnabled
                  ? 'Enabled for private LAN/shop server sync'
                  : 'Disabled — all shop records remain strictly local on this device'}
              </Text>
            </View>
          </View>
          <Switch
            value={cloudSyncEnabled}
            onValueChange={handleTogglePrivateCloudSync}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor="#ffffff"
          />
        </View>
      </View>

      {cloudSyncEnabled && (
        <>
      {/* 5b. Cloud Synchronization */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.cardHeader}>
          <MaterialCommunityIcons name="cloud-sync" size={20} color={colors.info} />
          <Text style={[styles.cardTitle, { color: colors.text }]}>
            Cloud Synchronization
          </Text>
        </View>
        <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
          Securely backup and synchronize your stall records with the cloud
        </Text>

        <View style={styles.syncStatusCard}>
          <View style={styles.syncStatusRow}>
            <View style={styles.syncStatusIndicator}>
              <View
                style={[
                  styles.syncDot,
                  { backgroundColor: syncState.isOnline ? colors.success : colors.danger },
                ]}
              />
              <Text style={[styles.syncStatusText, { color: colors.text }]}>
                {syncState.isOnline ? 'Cloud Connected' : 'Offline Mode (Local Storage Active)'}
              </Text>
            </View>
            <Text style={[styles.syncPendingText, { color: colors.textMuted }]}>
              {syncState.pendingCount === 0
                ? 'All records in sync'
                : `${syncState.pendingCount} pending to sync`}
            </Text>
          </View>

          {syncState.lastSyncTime ? (
            <Text style={[styles.syncTimeText, { color: colors.textSubtle }]}>
              Last Synced: {syncState.lastSyncTime}
            </Text>
          ) : null}
        </View>

        {/* User-friendly full-width Sync button */}
        <TouchableOpacity
          style={[styles.syncNowBtnFull, { backgroundColor: colors.info }]}
          onPress={() => syncService.syncNow()}
          disabled={syncState.isSyncing}
          activeOpacity={0.85}
        >
          {syncState.isSyncing ? (
            <>
              <ActivityIndicator size="small" color="#ffffff" />
              <Text style={styles.syncNowBtnText}>Synchronizing Records...</Text>
            </>
          ) : (
            <>
              <MaterialCommunityIcons name="sync" size={18} color="#ffffff" />
              <Text style={styles.syncNowBtnText}>Sync Cloud Data Now</Text>
            </>
          )}
        </TouchableOpacity>

        {/* Hidden Developer / Advanced Connection Settings */}
        <TouchableOpacity
          style={styles.advancedToggleBtn}
          onPress={() => setShowAdvancedConnection((prev) => !prev)}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons
            name={showAdvancedConnection ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={colors.textSubtle}
          />
          <Text style={[styles.advancedToggleText, { color: colors.textSubtle }]}>
            {showAdvancedConnection ? 'Hide Developer Settings' : 'Advanced Connection Settings'}
          </Text>
        </TouchableOpacity>

        {showAdvancedConnection && (
          <View style={[styles.advancedPanel, { borderColor: colors.border }]}>
            <View style={{ marginBottom: 12 }}>
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                Server Endpoint URL
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.inputBorder,
                    color: colors.text,
                  },
                ]}
                value={apiUrl}
                onChangeText={setApiUrl}
                placeholder="http://192.168.x.x:3001"
                placeholderTextColor={colors.textSubtle}
                autoCapitalize="none"
              />
            </View>

            <View style={{ marginBottom: 12 }}>
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                Subscription &amp; License Server URL (Render HTTPS)
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: colors.inputBg,
                      borderColor: colors.inputBorder,
                      color: colors.text,
                    },
                  ]}
                  value={subscriptionApiUrl}
                  onChangeText={setSubscriptionApiUrl}
                  placeholder="https://chicken-stall-license-server.onrender.com"
                  placeholderTextColor={colors.textSubtle}
                  autoCapitalize="none"
                />
                <TouchableOpacity
                  style={[
                    styles.secondaryBtn,
                    { paddingHorizontal: 12, backgroundColor: colors.cardElevated, borderColor: colors.primary },
                  ]}
                  onPress={handleTestSubscriptionConnection}
                  disabled={isTestingConnection}
                >
                  <Text style={[styles.secondaryBtnText, { color: colors.primary, fontWeight: '700' }]}>
                    Ping
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={{ marginBottom: 16 }}>
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                API Secret Token
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.inputBorder,
                    color: colors.text,
                  },
                ]}
                value={apiSecret}
                onChangeText={setApiSecret}
                placeholder="Stall API Secret"
                placeholderTextColor={colors.textSubtle}
                secureTextEntry
              />
            </View>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  { flex: 1, backgroundColor: colors.cardElevated, borderColor: colors.primary },
                ]}
                onPress={handleTestConnection}
                disabled={isTestingConnection}
                activeOpacity={0.8}
              >
                {isTestingConnection ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <>
                    <MaterialCommunityIcons name="lan-connect" size={16} color={colors.primary} style={{ marginRight: 6 }} />
                    <Text style={[styles.secondaryBtnText, { color: colors.primary, fontWeight: '700' }]}>
                      Test Ping
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  { flex: 1, backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
                onPress={handleSaveCloudSettings}
                activeOpacity={0.8}
              >
                <MaterialCommunityIcons name="content-save-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                <Text style={[styles.secondaryBtnText, { color: '#ffffff', fontWeight: '700' }]}>
                  Save URL
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      {/* 6. Automatic Scheduled Email Backup */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={[styles.cardHeader, { justifyContent: 'space-between' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <MaterialCommunityIcons name="email-fast-outline" size={20} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Automatic Email Backup
              </Text>
              <Text style={[styles.cardSubtitle, { color: colors.textMuted, marginBottom: 0 }]}>
                Scheduled daily / weekly business archives
              </Text>
            </View>
          </View>
          <Switch
            value={autoBackupEnabled}
            onValueChange={setAutoBackupEnabled}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor="#ffffff"
          />
        </View>

        {/* Recipient Email */}
        <View style={{ marginTop: 12, marginBottom: 12 }}>
          <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
            Recipient Email Address
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.inputBg,
                borderColor: colors.inputBorder,
                color: colors.text,
              },
            ]}
            value={backupEmail}
            onChangeText={setBackupEmail}
            placeholder="e.g. owner@chickenstall.com"
            placeholderTextColor={colors.textSubtle}
            autoCapitalize="none"
            keyboardType="email-address"
          />
        </View>

        {/* Frequency & Time */}
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Frequency</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TouchableOpacity
                style={[
                  styles.freqPill,
                  {
                    backgroundColor: backupFreq === 'daily' ? colors.primary : colors.cardElevated,
                    borderColor: backupFreq === 'daily' ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => setBackupFreq('daily')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.freqPillText,
                    { color: backupFreq === 'daily' ? '#ffffff' : colors.text },
                  ]}
                >
                  Daily
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.freqPill,
                  {
                    backgroundColor: backupFreq === 'weekly' ? colors.primary : colors.cardElevated,
                    borderColor: backupFreq === 'weekly' ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => setBackupFreq('weekly')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.freqPillText,
                    { color: backupFreq === 'weekly' ? '#ffffff' : colors.text },
                  ]}
                >
                  Weekly
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Backup Time (24h)</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: colors.inputBorder,
                  color: colors.text,
                },
              ]}
              value={backupTime}
              onChangeText={setBackupTime}
              placeholder="21:00"
              placeholderTextColor={colors.textSubtle}
              autoCapitalize="none"
            />
          </View>
        </View>

        {/* Timezone & Format Pills */}
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
          <View
            style={[
              styles.infoPill,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
          >
            <MaterialCommunityIcons name="earth" size={14} color={colors.textMuted} />
            <Text style={[styles.infoPillText, { color: colors.textMuted }]}>
              {backupTz}
            </Text>
          </View>
          <View
            style={[
              styles.infoPill,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
          >
            <MaterialCommunityIcons name="code-json" size={14} color={colors.textMuted} />
            <Text style={[styles.infoPillText, { color: colors.textMuted }]}>
              {backupFormat.toUpperCase()} Backup
            </Text>
          </View>
        </View>

        {/* Destination Folder / Tag */}
        <View style={{ marginBottom: 12 }}>
          <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
            Destination Folder / Tag
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.inputBg,
                borderColor: colors.inputBorder,
                color: colors.text,
              },
            ]}
            value={backupFolder}
            onChangeText={setBackupFolder}
            placeholder="ChickenStallBackups"
            placeholderTextColor={colors.textSubtle}
            autoCapitalize="none"
          />
          <Text style={{ fontSize: 10, color: colors.textSubtle, marginTop: 4 }}>
            ℹ️ SMTP backups are tagged with [Folder] so Gmail/Outlook can filter them into this folder automatically.
          </Text>
        </View>

        {/* Schedule Status Box */}
        <View
          style={[
            styles.syncStatusCard,
            { backgroundColor: colors.cardElevated, borderColor: colors.border, marginBottom: 14 },
          ]}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text style={[styles.syncStatusText, { color: colors.textMuted, fontSize: 11 }]}>
              Next Scheduled:
            </Text>
            <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary }}>
              {autoBackupEnabled && nextScheduledTime
                ? new Date(nextScheduledTime).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })
                : 'Disabled'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={[styles.syncStatusText, { color: colors.textMuted, fontSize: 11 }]}>
              Last Execution:
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '600', color: colors.text }}>
                {lastBackupTime
                  ? `${new Date(lastBackupTime).toLocaleDateString()} ${new Date(lastBackupTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'Never'}
              </Text>
              {lastBackupStatus !== 'idle' && (
                <View
                  style={{
                    backgroundColor: lastBackupStatus === 'success' ? '#064e3b' : '#7f1d1d',
                    paddingHorizontal: 6,
                    paddingVertical: 1,
                    borderRadius: 4,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 9,
                      fontWeight: '800',
                      color: lastBackupStatus === 'success' ? '#34d399' : '#f87171',
                      textTransform: 'uppercase',
                    }}
                  >
                    {lastBackupStatus}
                  </Text>
                </View>
              )}
            </View>
          </View>
          {lastBackupMessage ? (
            <Text
              style={{
                fontSize: 10,
                color: colors.textSubtle,
                fontStyle: 'italic',
                marginTop: 4,
                borderTopWidth: 1,
                borderTopColor: colors.border,
                paddingTop: 4,
              }}
            >
              {lastBackupMessage}
            </Text>
          ) : null}
        </View>

        {/* Action Buttons */}
        <View style={{ gap: 8, marginBottom: 10 }}>
          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: colors.primary }]}
            onPress={handleSaveAutoBackupSettings}
            disabled={isSavingAuto}
            activeOpacity={0.85}
          >
            {isSavingAuto ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <>
                <MaterialCommunityIcons name="content-save-outline" size={16} color="#ffffff" />
                <Text style={styles.saveBtnText}>Save Backup Schedule</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.syncNowBtn, { backgroundColor: colors.success }]}
            onPress={handleSendBackupNow}
            disabled={isSendingNow}
            activeOpacity={0.85}
          >
            {isSendingNow ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <>
                <MaterialCommunityIcons name="send" size={16} color="#ffffff" />
                <Text style={styles.syncNowBtnText}>Dispatch Backup Now</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Backup History Accordion */}
        <TouchableOpacity
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: 8,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
          onPress={() => setShowHistory(!showHistory)}
          activeOpacity={0.7}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MaterialCommunityIcons name="history" size={16} color={colors.textMuted} />
            <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>
              Backup History ({backupHistory.length})
            </Text>
          </View>
          <MaterialCommunityIcons
            name={showHistory ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={colors.textMuted}
          />
        </TouchableOpacity>

        {showHistory && (
          <View style={{ marginTop: 10, gap: 8 }}>
            {backupHistory.length === 0 ? (
              <Text style={{ fontSize: 11, color: colors.textSubtle, textAlign: 'center', paddingVertical: 10 }}>
                No backup audit records yet.
              </Text>
            ) : (
              backupHistory.slice(0, 5).map((item) => (
                <View
                  key={item.id}
                  style={{
                    backgroundColor: colors.cardElevated,
                    borderColor: colors.border,
                    borderWidth: 1,
                    borderRadius: 12,
                    padding: 10,
                    gap: 3,
                  }}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.text }}>
                      {new Date(item.timestamp).toLocaleString(undefined, {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </Text>
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: '800',
                        color: item.status === 'success' ? colors.success : colors.danger,
                        textTransform: 'uppercase',
                      }}
                    >
                      {item.status}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 10, color: colors.textMuted }}>
                    Recipient: {item.recipient} • {item.type}
                  </Text>
                  {item.fileSize && (
                    <Text style={{ fontSize: 10, color: colors.textSubtle }}>
                      Size: {item.fileSize} (Sales: {item.recordCount.sales}, Exp: {item.recordCount.expenses}, Stk: {item.recordCount.stock})
                    </Text>
                  )}
                  <Text style={{ fontSize: 10, color: colors.text, marginTop: 2 }}>
                    {item.message}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}
      </View>
        </>
      )}

      {/* 7. Danger Zone — Clear All Data (Reset) */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: isDark ? '#450a0a' : '#fef2f2',
            borderColor: isDark ? '#991b1b' : '#fecaca',
          },
        ]}
      >
        <View style={styles.cardHeader}>
          <MaterialCommunityIcons name="trash-can-outline" size={20} color={colors.danger} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.danger }]}>
              Delete All Data (Reset)
            </Text>
            <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
              Permanently wipe all transactions from this device
            </Text>
          </View>
          <View
            style={[
              styles.dangerBadge,
              { backgroundColor: isDark ? '#7f1d1d' : '#fee2e2' },
            ]}
          >
            <Text style={[styles.dangerBadgeText, { color: colors.danger }]}>
              {totalEntries} records
            </Text>
          </View>
        </View>

        {!showResetConfirm ? (
          <TouchableOpacity
            style={[styles.resetBtn, { backgroundColor: colors.danger }]}
            onPress={() => setShowResetConfirm(true)}
            disabled={totalEntries === 0}
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="alert" size={16} color="#ffffff" />
            <Text style={styles.resetBtnText}>
              Clear All Local Data ({totalEntries} records)
            </Text>
          </TouchableOpacity>
        ) : (
          <View
            style={[
              styles.resetConfirmBox,
              { backgroundColor: colors.card, borderColor: colors.danger },
            ]}
          >
            <Text style={[styles.resetConfirmTitle, { color: colors.danger }]}>
              ⚠️ Are you sure? This deletes all {totalEntries} local records!
            </Text>
            <Text style={[styles.resetConfirmSub, { color: colors.textMuted }]}>
              All transactions will be deleted. You cannot undo this unless you have an exported
              JSON backup.
            </Text>

            <View style={styles.resetConfirmBtns}>
              <TouchableOpacity
                style={[
                  styles.cancelResetBtn,
                  { backgroundColor: colors.cardElevated, borderColor: colors.border },
                ]}
                onPress={() => setShowResetConfirm(false)}
                activeOpacity={0.8}
              >
                <Text style={[styles.cancelResetText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.executeResetBtn, { backgroundColor: colors.danger }]}
                onPress={handleExecuteResetAll}
                activeOpacity={0.85}
              >
                <Text style={styles.executeResetText}>Yes, Delete All</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      {/* Restore Preview Confirmation Modal */}
      {pendingPayload && (
        <RestoreConfirmModal
          visible={showRestoreModal}
          fileName={pendingFileName}
          counts={{
            sales: pendingPayload.sales.length,
            expenses: pendingPayload.expenses.length,
            stock: pendingPayload.stock.length,
          }}
          onConfirm={handleConfirmRestore}
          onCancel={() => {
            setShowRestoreModal(false);
            setPendingPayload(null);
          }}
        />
      )}

      {/* Standardized AppDialog */}
      <AppDialog
        visible={dialog.visible}
        type={dialog.type}
        title={dialog.title}
        message={dialog.message}
        confirmLabel={dialog.confirmLabel}
        cancelLabel={dialog.cancelLabel}
        onConfirm={dialog.onConfirm || closeDialog}
        onCancel={dialog.onCancel || closeDialog}
        isProcessing={dialog.isProcessing}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  pageHeader: {
    marginBottom: 16,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '900',
  },
  pageSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
  },
  feedbackText: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  card: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  cardSubtitle: {
    fontSize: 12,
    marginBottom: 12,
  },
  themeSelectorRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  themePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  themePillText: {
    fontSize: 12,
    fontWeight: '800',
  },
  shopLogoPreview: {
    fontSize: 26,
    padding: 4,
    borderRadius: 10,
    backgroundColor: '#ffedd5',
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  input: {
    height: 48,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 14,
    fontWeight: '600',
    borderWidth: 1,
  },
  logoGrid: {
    gap: 8,
    paddingVertical: 4,
  },
  logoBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  logoBtnText: {
    fontSize: 20,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 14,
  },
  saveBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  sectionHeading: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 12,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  statBox: {
    flex: 1,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
  },
  statNumber: {
    fontSize: 22,
    fontWeight: '900',
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  statsFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statsFooterText: {
    fontSize: 11,
  },
  activeIndicator: {
    fontSize: 11,
    fontWeight: '800',
  },
  backupActions: {
    gap: 10,
  },
  backupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
  },
  backupBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  syncStatusCard: {
    borderRadius: 12,
    padding: 10,
    marginBottom: 14,
  },
  syncStatusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  syncStatusIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syncDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  syncStatusText: {
    fontSize: 12,
    fontWeight: '700',
  },
  syncPendingText: {
    fontSize: 11,
  },
  syncTimeText: {
    fontSize: 10,
    marginTop: 4,
  },
  syncBtnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  syncNowBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: 12,
  },
  syncNowBtnFull: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 12,
    marginTop: 8,
  },
  advancedToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 10,
    marginTop: 4,
  },
  advancedToggleText: {
    fontSize: 11,
    fontWeight: '600',
  },
  advancedPanel: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  syncNowBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  dangerBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  dangerBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    marginTop: 4,
  },
  resetBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  resetConfirmBox: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    gap: 8,
    marginTop: 4,
  },
  resetConfirmTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  resetConfirmSub: {
    fontSize: 11,
    lineHeight: 16,
  },
  resetConfirmBtns: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  cancelResetBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  cancelResetText: {
    fontSize: 12,
    fontWeight: '700',
  },
  executeResetBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  executeResetText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  freqPill: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  freqPillText: {
    fontSize: 12,
    fontWeight: '800',
  },
  infoPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
  },
  infoPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
