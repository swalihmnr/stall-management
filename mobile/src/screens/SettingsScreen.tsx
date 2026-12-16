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
import { getAppSettings, saveAppSettings } from '../database/settingsRepo';
import { exportDatabaseBackup } from '../services/backupService';
import { mobileSubscriptionApi } from '../services/subscriptionApi';
import {
  getMobileAutoEmailBackupConfig,
  saveMobileAutoEmailBackupConfig,
  type MobileAutoEmailBackupConfig,
} from '../services/autoEmailBackup';
import { getAllSales, importSalesBatch } from '../database/saleRepo';
import { getAllExpenses, importExpensesBatch } from '../database/expenseRepo';
import { getAllStock, importStockBatch } from '../database/stockRepo';
import { clearAllLocalData } from '../database/resetRepo';
import { RestoreConfirmModal } from '../components/RestoreConfirmModal';
import { AppDialog, DialogType } from '../components/AppDialog';
import { validateBackupPayload } from '../../../shared/src/validation';
import { AppData } from '../../../shared/src/types';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';

const LOGO_OPTIONS = ['🐓', '🐔', '🍗', '🥩', '🏪', '🏬', '🔪', '🍳'];

export function SettingsScreen({ onNavigateTab }: { onNavigateTab?: (tab: string) => void } = {}) {
  const { colors, isDark, themeMode, setThemeMode } = useTheme();
  const [shopName, setShopName] = useState('');
  const [shopLogo, setShopLogo] = useState('🐓');

  const [stats, setStats] = useState({ salesCount: 0, expensesCount: 0, stockCount: 0 });
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [backupEmail, setBackupEmail] = useState('');
  const [backupFolder, setBackupFolder] = useState('ChickenStallBackups');
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoFrequency, setAutoFrequency] = useState<'daily' | 'weekly'>('daily');
  const [autoTime, setAutoTime] = useState('21:00');
  const [autoMeta, setAutoMeta] = useState<MobileAutoEmailBackupConfig | null>(null);
  const [isSendingEmailBackup, setIsSendingEmailBackup] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Restore confirmation modal state
  const [pendingPayload, setPendingPayload] = useState<AppData | null>(null);
  const [pendingFileName, setPendingFileName] = useState('');
  const [showRestoreModal, setShowRestoreModal] = useState(false);

  // Danger zone reset confirmation state
  const [showResetConfirm, setShowResetConfirm] = useState(false);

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

  const loadSettingsAndStats = useCallback(async () => {
    try {
      const [appSettings, sales, expenses, stock, cfg] = await Promise.all([
        getAppSettings(),
        getAllSales(),
        getAllExpenses(),
        getAllStock(),
        getMobileAutoEmailBackupConfig(),
      ]);
      setShopName(appSettings.shopName || 'Chicken Stall');
      setShopLogo(appSettings.shopLogo || '🐓');
      setAutoMeta(cfg);
      setBackupEmail(cfg.recipientEmail || '');
      setBackupFolder(cfg.folder || 'ChickenStallBackups');
      setAutoEnabled(Boolean(cfg.enabled));
      setAutoFrequency(cfg.frequency || 'daily');
      setAutoTime(cfg.time || '21:00');
      setStats({
        salesCount: sales.length,
        expensesCount: expenses.length,
        stockCount: stock.length,
      });
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  }, []);

  useEffect(() => {
    loadSettingsAndStats();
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

  const handleSaveAutoBackupSchedule = async (nextEnabled?: boolean) => {
    const trimmed = backupEmail.trim();
    if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      showDialog('Invalid Email', 'Please enter a valid recipient email address.', 'warning');
      return;
    }
    const enabledVal = nextEnabled !== undefined ? nextEnabled : autoEnabled;
    const saved = await saveMobileAutoEmailBackupConfig({
      enabled: enabledVal,
      recipientEmail: trimmed,
      frequency: autoFrequency,
      time: autoTime.trim() || '21:00',
      folder: backupFolder.trim() || 'ChickenStallBackups',
    });
    setAutoMeta(saved);
    setFeedback(
      enabledVal
        ? `✓ Auto email backup scheduled (${saved.frequency} at ${saved.time})`
        : '✓ Auto email backup disabled'
    );
    setTimeout(() => setFeedback(null), 3000);
  };

  const handleSendEmailBackup = async () => {
    const trimmed = backupEmail.trim();
    const folder = backupFolder.trim() || 'ChickenStallBackups';
    if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      showDialog('Invalid Email', 'Please enter a valid recipient email address.', 'warning');
      return;
    }

    setIsSendingEmailBackup(true);
    try {
      const [sales, expenses, stock, appSettings] = await Promise.all([
        getAllSales(),
        getAllExpenses(),
        getAllStock(),
        getAppSettings(),
      ]);

      const res = await mobileSubscriptionApi.sendEmailBackup({
        ...(trimmed ? { recipientEmail: trimmed } : {}),
        folder,
        payload: {
          sales,
          expenses,
          stock,
          settings: {
            shopName: appSettings.shopName,
            shopLogo: appSettings.shopLogo,
          },
          lastUpdated: Date.now(),
        },
      });
      const saved = await saveMobileAutoEmailBackupConfig({
        recipientEmail: trimmed,
        folder,
        lastRunAt: new Date().toISOString(),
        lastStatus: 'success',
        lastMessage: res.message || `Backup emailed to ${res.recipient || trimmed}`,
      });
      setAutoMeta(saved);
      showDialog(
        'Email Backup Sent',
        res.message || `Backup emailed to ${res.recipient || trimmed}!`,
        'success'
      );
    } catch (err: any) {
      showDialog('Email Backup Failed', err?.message || 'Could not send backup email.', 'error');
    } finally {
      setIsSendingEmailBackup(false);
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

        {/* Direct Email & Gmail Storage Backup via Authenticated License Relay */}
        <View style={{ marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
              <MaterialCommunityIcons name="email-fast-outline" size={18} color={colors.primary} />
              <Text style={[styles.cardTitle, { color: colors.text, fontSize: 13 }]}>
                Email &amp; Gmail Storage Backup
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>Auto</Text>
              <Switch
                value={autoEnabled}
                onValueChange={(val) => {
                  setAutoEnabled(val);
                  handleSaveAutoBackupSchedule(val);
                }}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor="#ffffff"
              />
            </View>
          </View>
          <Text style={{ fontSize: 11, color: colors.textMuted }}>
            Emails your JSON backup with a Gmail label / Drive folder tag without saving shop sales or stock in MongoDB.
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
            placeholder="Account email (or verified recipient)"
            placeholderTextColor={colors.textSubtle}
            autoCapitalize="none"
            keyboardType="email-address"
          />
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
            placeholder="Gmail Label / Drive Folder (ChickenStallBackups)"
            placeholderTextColor={colors.textSubtle}
            autoCapitalize="none"
          />

          {autoEnabled && (
            <View
              style={{
                backgroundColor: colors.cardElevated,
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: 12,
                padding: 12,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 8,
                    alignItems: 'center',
                    backgroundColor: autoFrequency === 'daily' ? colors.primary : colors.card,
                    borderWidth: 1,
                    borderColor: autoFrequency === 'daily' ? colors.primary : colors.border,
                  }}
                  onPress={() => setAutoFrequency('daily')}
                >
                  <Text style={{ fontSize: 11, fontWeight: '800', color: autoFrequency === 'daily' ? '#fff' : colors.text }}>
                    Daily
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 8,
                    alignItems: 'center',
                    backgroundColor: autoFrequency === 'weekly' ? colors.primary : colors.card,
                    borderWidth: 1,
                    borderColor: autoFrequency === 'weekly' ? colors.primary : colors.border,
                  }}
                  onPress={() => setAutoFrequency('weekly')}
                >
                  <Text style={{ fontSize: 11, fontWeight: '800', color: autoFrequency === 'weekly' ? '#fff' : colors.text }}>
                    Weekly
                  </Text>
                </TouchableOpacity>
              </View>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.inputBorder,
                    color: colors.text,
                  },
                ]}
                value={autoTime}
                onChangeText={setAutoTime}
                placeholder="Backup Time (24h, e.g. 21:00)"
                placeholderTextColor={colors.textSubtle}
                autoCapitalize="none"
              />
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.primary }]}
                onPress={() => handleSaveAutoBackupSchedule()}
                activeOpacity={0.8}
              >
                <Text style={[styles.saveBtnText, { color: colors.primary }]}>Save Auto Schedule</Text>
              </TouchableOpacity>
            </View>
          )}

          {autoMeta?.lastRunAt ? (
            <Text style={{ fontSize: 10, color: colors.textSubtle }}>
              Last sent: {new Date(autoMeta.lastRunAt).toLocaleString()} ({autoMeta.lastStatus})
            </Text>
          ) : null}

          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: totalEntries === 0 ? 0.5 : 1 }]}
            onPress={handleSendEmailBackup}
            disabled={isSendingEmailBackup || totalEntries === 0}
            activeOpacity={0.85}
          >
            {isSendingEmailBackup ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <>
                <MaterialCommunityIcons name="send" size={16} color="#ffffff" />
                <Text style={styles.saveBtnText}>Send Backup to Email Now</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 5. Danger Zone — Clear All Data (Reset) */}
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
