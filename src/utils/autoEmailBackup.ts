import { subscriptionApi, LS_CUSTOMER_INFO_KEY } from '../services/subscriptionApi';

export const LS_AUTO_EMAIL_BACKUP_KEY = 'chicken_stall_auto_email_backup_v1';

export interface AutoEmailBackupConfig {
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

function getDefaultEmail(): string {
  try {
    const raw = localStorage.getItem(LS_CUSTOMER_INFO_KEY);
    return raw ? String(JSON.parse(raw)?.email || '') : '';
  } catch {
    return '';
  }
}

export function getAutoEmailBackupConfig(): AutoEmailBackupConfig {
  const fallback: AutoEmailBackupConfig = {
    enabled: false,
    recipientEmail: getDefaultEmail(),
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
    const raw = localStorage.getItem(LS_AUTO_EMAIL_BACKUP_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      ...fallback,
      ...parsed,
      recipientEmail: parsed.recipientEmail ?? fallback.recipientEmail,
      folder: parsed.folder || 'ChickenStallBackups',
    };
  } catch {
    return fallback;
  }
}

export function saveAutoEmailBackupConfig(partial: Partial<AutoEmailBackupConfig>): AutoEmailBackupConfig {
  const next = { ...getAutoEmailBackupConfig(), ...partial };
  try {
    localStorage.setItem(LS_AUTO_EMAIL_BACKUP_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

function getLocalDateString(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isAutoBackupDue(cfg: AutoEmailBackupConfig, now: Date): boolean {
  if (!cfg.enabled) return false;
  const today = getLocalDateString(now);
  if (cfg.lastRunDate === today) return false;
  if (cfg.frequency === 'weekly' && now.getDay() !== cfg.dayOfWeek) return false;

  const [hhStr, mmStr] = (cfg.time || '21:00').split(':');
  const targetMinutes = (parseInt(hhStr || '21', 10) || 0) * 60 + (parseInt(mmStr || '0', 10) || 0);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  return currentMinutes >= targetMinutes;
}

let inFlight = false;

export async function maybeRunWebAutoEmailBackup(params: {
  isAuthenticated: boolean;
  isOnline: boolean;
  sales: any[];
  expenses: any[];
  stock: any[];
  shopName: string;
  shopLogo: string;
}): Promise<void> {
  if (inFlight || !params.isAuthenticated || !params.isOnline) return;
  const total = params.sales.length + params.expenses.length + params.stock.length;
  if (total === 0) return;

  const cfg = getAutoEmailBackupConfig();
  const now = new Date();
  if (!isAutoBackupDue(cfg, now)) return;

  inFlight = true;
  const today = getLocalDateString(now);
  try {
    const trimmed = cfg.recipientEmail.trim();
    const res = await subscriptionApi.sendEmailBackup({
      ...(trimmed ? { recipientEmail: trimmed } : {}),
      folder: cfg.folder.trim() || 'ChickenStallBackups',
      isAuto: true,
      payload: {
        sales: params.sales,
        expenses: params.expenses,
        stock: params.stock,
        settings: { shopName: params.shopName, shopLogo: params.shopLogo },
        lastUpdated: Date.now(),
      },
    });
    saveAutoEmailBackupConfig({
      lastRunDate: today,
      lastRunAt: new Date().toISOString(),
      lastStatus: 'success',
      lastMessage: res.message || `Auto backup emailed to ${res.recipient || trimmed}`,
    });
  } catch (err: any) {
    saveAutoEmailBackupConfig({
      lastRunAt: new Date().toISOString(),
      lastStatus: 'error',
      lastMessage: err?.message || 'Auto email backup failed',
    });
  } finally {
    inFlight = false;
  }
}

