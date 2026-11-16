import * as SQLite from 'expo-sqlite';
import { runMigrationsOnDb } from './migrations';

let dbInitPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Returns a singleton SQLite database connection.
 * Configured with Write-Ahead Logging (WAL), foreign keys enabled,
 * and guaranteed to have completed all schema migrations before queries execute.
 */
export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbInitPromise) {
    dbInitPromise = (async () => {
      let db: SQLite.SQLiteDatabase;
      if (typeof SQLite.openDatabaseAsync === 'function') {
        db = await SQLite.openDatabaseAsync('chicken_stall.db');
      } else if (typeof (SQLite as any).openDatabaseSync === 'function') {
        db = (SQLite as any).openDatabaseSync('chicken_stall.db');
      } else {
        db = (SQLite as any).openDatabase('chicken_stall.db');
      }

      try {
        await db.execAsync('PRAGMA journal_mode = WAL;');
        await db.execAsync('PRAGMA foreign_keys = ON;');
      } catch (err) {
        console.warn('Could not set WAL or foreign keys pragma:', err);
      }

      // Guarantee schema is fully migrated before any component runs queries
      await runMigrationsOnDb(db);

      return db;
    })().catch((err) => {
      // Reset promise on initialization failure so next call can retry
      dbInitPromise = null;
      throw err;
    });
  }

  return dbInitPromise;
}
