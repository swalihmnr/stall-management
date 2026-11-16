import * as SQLite from 'expo-sqlite';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sales (
        id TEXT PRIMARY KEY NOT NULL,
        date TEXT NOT NULL,
        weight_grams INTEGER NOT NULL,
        weight_kg REAL NOT NULL,
        pieces INTEGER,
        price_per_kg_paise INTEGER NOT NULL,
        total_amount_paise INTEGER NOT NULL,
        payment_method TEXT NOT NULL CHECK(payment_method IN ('cash', 'upi')),
        created_at INTEGER NOT NULL,
        synced INTEGER NOT NULL DEFAULT 0,
        synced_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);
      CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
      CREATE INDEX IF NOT EXISTS idx_sales_synced ON sales(synced);

      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY NOT NULL,
        date TEXT NOT NULL,
        description TEXT NOT NULL,
        amount_paise INTEGER NOT NULL,
        category TEXT,
        created_at INTEGER NOT NULL,
        synced INTEGER NOT NULL DEFAULT 0,
        synced_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
      CREATE INDEX IF NOT EXISTS idx_expenses_created_at ON expenses(created_at);
      CREATE INDEX IF NOT EXISTS idx_expenses_synced ON expenses(synced);

      CREATE TABLE IF NOT EXISTS stock (
        id TEXT PRIMARY KEY NOT NULL,
        date TEXT UNIQUE NOT NULL,
        opening_stock_grams INTEGER NOT NULL,
        opening_stock_kg REAL NOT NULL,
        opening_qty INTEGER NOT NULL,
        purchased_grams INTEGER NOT NULL,
        purchased_kg REAL NOT NULL,
        purchased_qty INTEGER NOT NULL,
        price_per_kg_paise INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        synced INTEGER NOT NULL DEFAULT 0,
        synced_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_stock_date ON stock(date);
      CREATE INDEX IF NOT EXISTS idx_stock_synced ON stock(synced);

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_queue (
        id TEXT PRIMARY KEY NOT NULL,
        entity_type TEXT NOT NULL CHECK(entity_type IN ('sale', 'expense', 'stock')),
        action TEXT NOT NULL CHECK(action IN ('upsert', 'delete')),
        record_id TEXT NOT NULL,
        payload TEXT,
        timestamp INTEGER NOT NULL,
        retry_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_sync_queue_timestamp ON sync_queue(timestamp);
    `,
  },
];

/**
 * Runs pending schema migrations directly on the given database handle.
 * Wrapped in transactions to guarantee atomic execution and protect user data.
 */
export async function runMigrationsOnDb(db: SQLite.SQLiteDatabase): Promise<void> {
  // Ensure migration metadata tracking table exists first
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = await db.getAllAsync<{ version: number }>(
    'SELECT version FROM schema_migrations'
  );
  const appliedVersions = new Set(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (!appliedVersions.has(migration.version)) {
      console.log(`[SQLite Migration] Applying v${migration.version}: ${migration.name}`);
      try {
        await db.withTransactionAsync(async () => {
          await db.execAsync(migration.sql);
          await db.runAsync(
            'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?);',
            [migration.version, migration.name, Date.now()]
          );
        });
        console.log(`[SQLite Migration] Successfully applied v${migration.version}: ${migration.name}`);
      } catch (err) {
        console.error(`[SQLite Migration] Failed to apply v${migration.version} (${migration.name}):`, err);
        throw err;
      }
    }
  }
}

/**
 * Public helper to run migrations (idempotent, safe to call anytime).
 */
export async function runMigrations(): Promise<void> {
  const { getDatabase } = await import('./connection');
  const db = await getDatabase();
  await runMigrationsOnDb(db);
}
