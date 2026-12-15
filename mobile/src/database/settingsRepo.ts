import { getDatabase } from './connection';
import { AppSettings } from '../../../shared/src/types';

export async function getSetting(key: string, defaultValue: string = ''): Promise<string> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ? LIMIT 1',
    [key]
  );
  return row ? row.value : defaultValue;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
    [key, value]
  );
}

export async function getAppSettings(): Promise<AppSettings> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    'SELECT key, value FROM app_settings'
  );

  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }

  return {
    id: 'app_settings',
    shopName: map.shopName || 'Chicken Stall',
    shopLogo: map.shopLogo || '🐓',
    backupEmail: map.backupEmail || '',
    backupEmailEnabled: map.backupEmailEnabled === 'true',
    lastBackupTime: map.lastBackupTime || undefined,
    lastBackupStatus: (map.lastBackupStatus as any) || 'idle',
    lastBackupMessage: map.lastBackupMessage || undefined,
    lastSyncTime: map.lastSyncTime || undefined,
    apiUrl: map.apiUrl || '', // Resolved dynamically via apiConfig (LAN IP in dev or explicit URL)
    apiSecret: map.apiSecret || '',
    themeMode: (map.themeMode as any) || 'dark',
  };
}

export async function saveAppSettings(settings: Partial<AppSettings>): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (const [key, val] of Object.entries(settings)) {
      if (val !== undefined && key !== 'id') {
        await db.runAsync(
          'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
          [key, String(val)]
        );
      }
    }
  });
}

