import { getDatabase } from './connection';
import { SyncQueueItem } from '../../../shared/src/types';

interface SyncQueueDbRow {
  id: string;
  entity_type: 'sale' | 'expense' | 'stock';
  action: 'upsert' | 'delete';
  record_id: string;
  payload: string | null;
  timestamp: number;
  retry_count: number;
  last_error: string | null;
}

function mapRowToQueue(row: SyncQueueDbRow): SyncQueueItem {
  return {
    id: row.id,
    entityType: row.entity_type,
    action: row.action,
    recordId: row.record_id,
    payload: row.payload ? JSON.parse(row.payload) : undefined,
    timestamp: row.timestamp,
    retryCount: row.retry_count,
    lastError: row.last_error || undefined,
  };
}

export async function getPendingQueue(): Promise<SyncQueueItem[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<SyncQueueDbRow>(
    'SELECT * FROM sync_queue ORDER BY timestamp ASC'
  );
  return rows.map(mapRowToQueue);
}

export async function getPendingCount(): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM sync_queue'
  );
  return row ? row.count : 0;
}

export async function removeQueueItem(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM sync_queue WHERE id = ?', [id]);
}

export async function recordQueueError(id: string, errorMessage: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE sync_queue SET retry_count = retry_count + 1, last_error = ? WHERE id = ?',
    [errorMessage, id]
  );
}

export async function clearSyncedFlags(recordIds: string[], entityType: 'sale' | 'expense' | 'stock'): Promise<void> {
  if (recordIds.length === 0) return;
  const db = await getDatabase();
  const placeholders = recordIds.map(() => '?').join(',');
  const table = entityType === 'sale' ? 'sales' : entityType === 'expense' ? 'expenses' : 'stock';
  await db.runAsync(
    `UPDATE ${table} SET synced = 1, synced_at = ? WHERE id IN (${placeholders})`,
    [Date.now(), ...recordIds]
  );
}

