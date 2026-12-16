import NetInfo from '@react-native-community/netinfo';
import { getAppSettings, getSetting, setSetting } from '../database/settingsRepo';
import { getAllSales } from '../database/saleRepo';
import { getAllExpenses } from '../database/expenseRepo';
import { getAllStock } from '../database/stockRepo';
import {
  mobileSubscriptionApi,
  SETTING_KEY_CUSTOMER_INFO,
} from './subscriptionApi';

export const SETTING_KEY_AUTO_EMAIL_BACKUP = 'auto_email_backup_cfg_v1';

export interface MobileAutoEmailBackupConfig {
  enabled: boolean;
  recipientEmail: string;
  frequency: 'daily' | 'weekly';
  dayOfWeek: number;
  time: string;
  folder: string;
  lastRunDate: string | null;
  lastRunAt: string | null;
  lastStatus: 'idle' | 'success' | 'error';
  lastMessage: string;
}

export async function getMobileAutoEmailBackupConfig(): Promise<MobileAutoEmailBackupConfig> {
  let defaultEmail = '';
  try {
    const rawCustomer = await getSetting(SETTING_KEY_CUSTOMER_INFO, '');
    if (rawCustomer) {
      defaultEmail = String(JSON.parse(rawCustomer)?.email || '');
    }
  } catch {}

  const fallback: MobileAutoEmailBackupConfig = {
    enabled: false,
    recipientEmail: defaultEmail,
    frequency: 'daily',
    dayOfWeek: 0,
    time: '21:00',
    folder: 'ChickenStallBackups',
    lastRunDate: null,
    lastRunAt: null,
    lastStatus: 'idle',
    lastMessage: '',
  };

  try {
    const raw = await getSetting(SETTING_KEY_AUTO_EMAIL_BACKUP, '');
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      ...fallback,
      ...parsed,
      recipientEmail: parsed.recipientEmail || fallback.recipientEmail,
      folder: parsed.folder || 'ChickenStallBackups',
    };
  } catch {
    return fallback;
  }
}

export async function saveMobileAutoEmailBackupConfig(
  partial: Partial<MobileAutoEmailBackupConfig>
): Promise<MobileAutoEmailBackupConfig> {
  const current = await getMobileAutoEmailBackupConfig();
  const next = { ...current, ...partial };
  await setSetting(SETTING_KEY_AUTO_EMAIL_BACKUP, JSON.stringify(next));
  return next;
}

function getLocalDateString(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isAutoBackupDue(cfg: MobileAutoEmailBackupConfig, now: Date): boolean {
  if (!cfg.enabled) return false;
  const today = getLocalDateString(now);
  if (cfg.lastRunDate === today) return false;
  if (cfg.frequency === 'weekly' && now.getDay() !== cfg.dayOfWeek) return false;

  const [hhStr, mmStr] = (cfg.time || '21:00').split(':');
  const targetMinutes = (parseInt(hhStr || '21', 10) || 0) * 60 + (parseInt(mmStr || '0', 10) || 0);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  return currentMinutes >= targetMinutes;
}

let mobileInFlight = false;

export async function maybeRunMobileAutoEmailBackup(isAuthenticated: boolean): Promise<void> {
  if (mobileInFlight || !isAuthenticated) return;

  const net = await NetInfo.fetch().catch(() => null);
  if (!net || !net.isConnected) return;

  const cfg = await getMobileAutoEmailBackupConfig();
  const now = new Date();
  if (!isAutoBackupDue(cfg, now)) return;

  mobileInFlight = true;
  const today = getLocalDateString(now);
  try {
    const [sales, expenses, stock, appSettings] = await Promise.all([
      getAllSales(),
      getAllExpenses(),
      getAllStock(),
      getAppSettings(),
    ]);
    if (sales.length + expenses.length + stock.length === 0) return;

    const trimmed = cfg.recipientEmail.trim();
    const res = await mobileSubscriptionApi.sendEmailBackup({
      ...(trimmed ? { recipientEmail: trimmed } : {}),
      folder: cfg.folder.trim() || 'ChickenStallBackups',
      isAuto: true,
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

    await saveMobileAutoEmailBackupConfig({
      lastRunDate: today,
      lastRunAt: new Date().toISOString(),
      lastStatus: 'success',
      lastMessage: res.message || `Auto backup emailed to ${res.recipient || trimmed}`,
    });
  } catch (err: any) {
    await saveMobileAutoEmailBackupConfig({
      lastRunAt: new Date().toISOString(),
      lastStatus: 'error',
      lastMessage: err?.message || 'Auto email backup failed',
    });
  } finally {
    mobileInFlight = false;
  }
}

