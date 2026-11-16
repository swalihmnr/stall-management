import { getDatabase } from './connection';

/**
 * Permanently deletes all transactional data (sales, expenses, stock, sync queue)
 * from the mobile SQLite database. Corresponds to web's clearAllData().
 */
export async function clearAllLocalData(): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM sales;');
    await db.runAsync('DELETE FROM expenses;');
    await db.runAsync('DELETE FROM stock;');
    await db.runAsync('DELETE FROM sync_queue;');
  });
}

