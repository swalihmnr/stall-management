import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { query, hasPostgres, testConnection } from '../postgres/pool.js';
import {
  CustomerModel,
  SubscriptionModel,
  PaymentModel,
  AuditLogModel,
  PlanModel,
} from '../db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SAAS_DB_FILE = path.join(__dirname, '..', '..', 'data', 'saas_db.json');

// Neon Free-Tier Limits
export const NEON_LIMITS = {
  storageLimitBytes: 524288000, // 500 MiB / 0.5 GiB
  storageLimitMb: 500,
  maxComputeUnits: 0.25,
  autoSuspendMinutes: 5,
  maxPooledConnections: 10000,
  pitrRetentionHours: 24,
};

/**
 * Gathers comprehensive storage metrics, table-by-table sizes, and quota consumption.
 */
export async function getStorageMetrics() {
  const isPg = hasPostgres();

  let totalSizeBytes = 0;
  let tablesBreakdown = [];
  let connectionInfo = { connected: false };

  if (isPg) {
    try {
      connectionInfo = await testConnection();

      // 1. Total Database Size in PostgreSQL
      const sizeRes = await query('SELECT pg_database_size(current_database()) as total_bytes');
      totalSizeBytes = parseInt(sizeRes.rows[0]?.total_bytes || '0', 10);

      // 2. Table-by-table footprint
      const tableQuery = `
        SELECT
          table_name,
          pg_total_relation_size(quote_ident(table_name)) as total_bytes,
          pg_relation_size(quote_ident(table_name)) as table_bytes,
          pg_indexes_size(quote_ident(table_name)) as index_bytes
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name LIKE 'saas_%'
        ORDER BY total_bytes DESC;
      `;
      const tableRes = await query(tableQuery);

      tablesBreakdown = tableRes.rows.map((r) => ({
        tableName: r.table_name,
        totalBytes: parseInt(r.total_bytes, 10),
        tableBytes: parseInt(r.table_bytes, 10),
        indexBytes: parseInt(r.index_bytes, 10),
        totalFormatted: formatBytes(parseInt(r.total_bytes, 10)),
      }));
    } catch (err) {
      console.warn('[StorageService] Error querying PostgreSQL storage stats:', err.message);
    }
  }

  // Fallback / Supplementary: check local JSON store size if running file-backed
  if (totalSizeBytes === 0 && fs.existsSync(SAAS_DB_FILE)) {
    try {
      const stats = fs.statSync(SAAS_DB_FILE);
      totalSizeBytes = stats.size;
      tablesBreakdown = [
        {
          tableName: 'saas_db.json (Local Persistence Fallback)',
          totalBytes: stats.size,
          tableBytes: stats.size,
          indexBytes: 0,
          totalFormatted: formatBytes(stats.size),
        },
      ];
    } catch {}
  }

  // Count core records
  const [customers, subscriptions, payments, auditLogs, plans] = await Promise.all([
    CustomerModel.find(),
    SubscriptionModel.find(),
    PaymentModel.find(),
    AuditLogModel.find(),
    PlanModel.find(),
  ]);

  const quotaPercent = Math.min(100, Number(((totalSizeBytes / NEON_LIMITS.storageLimitBytes) * 100).toFixed(2)));

  return {
    databaseEngine: isPg ? 'Neon PostgreSQL (Serverless)' : 'JSON Store (Local Fallback)',
    connection: connectionInfo,
    storage: {
      usedBytes: totalSizeBytes,
      usedFormatted: formatBytes(totalSizeBytes),
      neonQuotaBytes: NEON_LIMITS.storageLimitBytes,
      neonQuotaMb: NEON_LIMITS.storageLimitMb,
      quotaUsedPercent: quotaPercent,
      quotaRemainingFormatted: formatBytes(Math.max(0, NEON_LIMITS.storageLimitBytes - totalSizeBytes)),
    },
    counts: {
      customers: customers.length,
      subscriptions: subscriptions.length,
      payments: payments.length,
      auditLogs: auditLogs.length,
      plans: plans.length,
    },
    tables: tablesBreakdown,
    limits: NEON_LIMITS,
    retentionRecommendations: {
      auditLogPruningSuggested: auditLogs.length > 10000,
      estimatedDaysOfCapacityRemaining: totalSizeBytes === 0 ? '> 365' : Math.round((NEON_LIMITS.storageLimitBytes - totalSizeBytes) / Math.max(1024, totalSizeBytes / 30)),
    },
  };
}

/**
 * Prunes audit logs older than a configurable number of days to conserve quota.
 */
export async function pruneOldAuditLogs(retentionDays = 180) {
  const cutoffDate = new Date(Date.now() - retentionDays * 86400000).toISOString();
  let deletedCount = 0;

  if (hasPostgres()) {
    const res = await query('DELETE FROM saas_audit_logs WHERE created_at < $1 RETURNING id', [cutoffDate]);
    deletedCount = res.rowCount || 0;
  } else {
    const all = await AuditLogModel.find();
    const kept = all.filter((l) => new Date(l.createdAt).getTime() >= new Date(cutoffDate).getTime());
    deletedCount = all.length - kept.length;
    // Update store
    for (const log of all) {
      if (new Date(log.createdAt).getTime() < new Date(cutoffDate).getTime()) {
        await AuditLogModel.deleteById(log.id);
      }
    }
  }

  return {
    success: true,
    deletedCount,
    retentionDays,
    cutoffDate,
  };
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

