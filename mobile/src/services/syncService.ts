import NetInfo from '@react-native-community/netinfo';
import {
  getPendingQueue,
  removeQueueItem,
  recordQueueError,
  clearSyncedFlags,
  getPendingCount,
} from '../database/syncQueueRepo';
import { getAppSettings, getSetting } from '../database/settingsRepo';
import { getResolvedApiUrl, getResolvedApiSecret } from './apiConfig';
import { getAllSales } from '../database/saleRepo';
import { getAllExpenses } from '../database/expenseRepo';
import { getAllStock } from '../database/stockRepo';

export interface SyncState {
  isOnline: boolean;
  isSyncing: boolean;
  cloudSyncEnabled: boolean;
  pendingCount: number;
  lastSyncTime: string | null;
  lastError: string | null;
}

type SyncListener = (state: SyncState) => void;

class MobileSyncService {
  private listeners: Set<SyncListener> = new Set();
  private isSyncing = false;
  private isOnline = true;
  private cloudSyncEnabled = false;
  private pendingCount = 0;
  private lastSyncTime: string | null = null;
  private lastError: string | null = null;

  constructor() {
    this.initNetworkListener();
  }

  private async isCloudSyncActive(): Promise<boolean> {
    try {
      const enabled = (await getSetting('cloudSyncEnabled', 'false')) === 'true';
      if (!enabled) {
        this.cloudSyncEnabled = false;
        return false;
      }
      const apiUrl = await getResolvedApiUrl();
      const valid = Boolean(apiUrl && /^https?:\/\/.+/i.test(apiUrl.trim()));
      this.cloudSyncEnabled = valid;
      return valid;
    } catch {
      this.cloudSyncEnabled = false;
      return false;
    }
  }

  private initNetworkListener() {
    NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      const wasOffline = !this.isOnline;
      this.isOnline = online;

      if (wasOffline && online) {
        this.isCloudSyncActive()
          .then((active) => {
            if (active) {
              this.syncNow().catch(() => {});
            }
          })
          .catch(() => {});
      }
      this.notify();
    });
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  public getState(): SyncState {
    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      cloudSyncEnabled: this.cloudSyncEnabled,
      pendingCount: this.pendingCount,
      lastSyncTime: this.lastSyncTime,
      lastError: this.lastError,
    };
  }

  private notify() {
    const state = this.getState();
    this.listeners.forEach((l) => {
      try {
        l(state);
      } catch (err) {
        console.error('Error notifying sync listener:', err);
      }
    });
  }

  public async refreshPendingCount(): Promise<number> {
    try {
      await this.isCloudSyncActive();
      this.pendingCount = await getPendingCount();
      this.notify();
      return this.pendingCount;
    } catch {
      return 0;
    }
  }

  public async syncNow(): Promise<{ success: boolean; syncedCount: number; error?: string }> {
    const active = await this.isCloudSyncActive();
    if (!active) {
      this.notify();
      return { success: false, syncedCount: 0, error: 'Cloud synchronization is disabled.' };
    }

    if (this.isSyncing) {
      return { success: false, syncedCount: 0, error: 'Sync already in progress' };
    }

    const netState = await NetInfo.fetch();
    if (!netState.isConnected) {
      this.isOnline = false;
      this.notify();
      return { success: false, syncedCount: 0, error: 'Device is offline' };
    }

    this.isOnline = true;
    this.isSyncing = true;
    this.lastError = null;
    this.notify();

    try {
      const queue = await getPendingQueue();
      if (queue.length === 0) {
        this.isSyncing = false;
        this.notify();
        return { success: true, syncedCount: 0 };
      }

      const settings = await getAppSettings();
      const apiUrl = await getResolvedApiUrl();
      if (!apiUrl || !/^https?:\/\/.+/i.test(apiUrl.trim())) {
        this.isSyncing = false;
        this.notify();
        return { success: false, syncedCount: 0, error: 'Backup server URL not configured' };
      }
      const endpoint = `${apiUrl.replace(/\/$/, '')}/api/sync`;

      // Fetch all records for complete state sync or queue delivery
      const [sales, expenses, stock] = await Promise.all([
        getAllSales(),
        getAllExpenses(),
        getAllStock(),
      ]);

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      const apiSecret = await getResolvedApiSecret();
      if (apiSecret) {
        headers['x-api-secret'] = apiSecret;
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sales,
          expenses,
          stock,
          queue,
          shopName: settings.shopName,
          shopLogo: settings.shopLogo,
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Server returned ${response.status}: ${errText || response.statusText}`);
      }

      // Sync successful: mark queue items as cleared and records as synced
      const saleIds: string[] = [];
      const expenseIds: string[] = [];
      const stockIds: string[] = [];

      for (const item of queue) {
        if (item.entityType === 'sale') saleIds.push(item.recordId);
        else if (item.entityType === 'expense') expenseIds.push(item.recordId);
        else if (item.entityType === 'stock') stockIds.push(item.recordId);
        await removeQueueItem(item.id);
      }

      await Promise.all([
        clearSyncedFlags(saleIds, 'sale'),
        clearSyncedFlags(expenseIds, 'expense'),
        clearSyncedFlags(stockIds, 'stock'),
      ]);

      this.pendingCount = await getPendingCount();
      this.lastSyncTime = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      this.isSyncing = false;
      this.notify();

      return { success: true, syncedCount: queue.length };
    } catch (err: any) {
      console.warn('Mobile sync deferred (server unreachable):', err?.message || err);
      this.lastError = err.message || 'Sync failed';
      this.isSyncing = false;
      this.pendingCount = await getPendingCount();
      this.notify();

      // Record retry for items
      try {
        const queue = await getPendingQueue();
        for (const item of queue) {
          await recordQueueError(item.id, this.lastError || 'Network failure');
        }
      } catch {}

      return { success: false, syncedCount: 0, error: this.lastError || undefined };
    }
  }
}

export const syncService = new MobileSyncService();
