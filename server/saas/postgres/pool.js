import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const { Pool } = pg;

const DATABASE_URL = process.env.DATABASE_URL || process.env.NEON_DATABASE_URL || '';

let pool = null;
let isPostgresAvailable = false;

if (DATABASE_URL) {
  try {
    const isNeon = DATABASE_URL.includes('neon.tech');

    pool = new Pool({
      connectionString: DATABASE_URL,
      // Neon requires SSL. When using PgBouncer pooler, SSL mode require is standard.
      ssl: isNeon || DATABASE_URL.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined,
      max: 10, // Ideal pool size for serverless compute units
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });

    pool.on('error', (err) => {
      console.error('[PostgreSQL-Pool] Unexpected client error:', err.message);
    });

    isPostgresAvailable = true;
    console.log(`[PostgreSQL-Pool] Initialized pool for ${isNeon ? 'Neon Serverless PostgreSQL' : 'PostgreSQL'}`);
  } catch (err) {
    console.error('[PostgreSQL-Pool] Pool initialization failed:', err.message);
    pool = null;
    isPostgresAvailable = false;
  }
} else {
  console.log('[PostgreSQL-Pool] No DATABASE_URL provided. Running in file-store persistence mode.');
}

/**
 * Executes a single SQL query using a pooled connection.
 */
export async function query(text, params = []) {
  if (!pool) {
    throw new Error('PostgreSQL database pool is not initialized (DATABASE_URL not set)');
  }
  const start = Date.now();
  try {
    const res = await pool.query(text, params);
    const duration = Date.now() - start;
    if (process.env.DEBUG_SQL) {
      console.log(`[SQL] executed: ${text.slice(0, 80)}... [${duration}ms] rows: ${res.rowCount}`);
    }
    return res;
  } catch (err) {
    console.error(`[SQL Error] in query: ${text.slice(0, 100)}`, err.message);
    throw err;
  }
}

/**
 * Executes operations inside an ACID transaction.
 */
export async function withTransaction(callback) {
  if (!pool) {
    throw new Error('PostgreSQL database pool is not initialized');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Health check to verify database connectivity and measure latency.
 */
export async function testConnection() {
  if (!pool) return { connected: false, error: 'DATABASE_URL not configured' };
  try {
    const start = Date.now();
    const res = await pool.query('SELECT NOW() as current_time, current_database() as db_name, version() as version');
    const latencyMs = Date.now() - start;
    return {
      connected: true,
      database: res.rows[0]?.db_name,
      serverTime: res.rows[0]?.current_time,
      version: res.rows[0]?.version?.split(' on ')[0] || res.rows[0]?.version,
      latencyMs,
    };
  } catch (err) {
    return { connected: false, error: err.message };
  }
}

export function getPool() {
  return pool;
}

export function hasPostgres() {
  return isPostgresAvailable && Boolean(pool);
}

