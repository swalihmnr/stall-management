import { useState, useEffect, useCallback } from 'react';
import { adminApi } from '../api';
import {
  Settings,
  Save,
  Check,
  RefreshCw,
  Globe,
  CreditCard,
  Shield,
  Database,
  HardDrive,
  Cpu,
  Trash2,
  Zap,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  BarChart3,
} from 'lucide-react';
import { SaaSSettings } from '../../../shared/src/types';

// ─── Storage Stats Types ──────────────────────────────────────────────────────

interface StorageStats {
  databaseEngine: string;
  connection: { connected: boolean; database?: string; latencyMs?: number };
  storage: {
    usedBytes: number;
    usedFormatted: string;
    neonQuotaBytes: number;
    neonQuotaMb: number;
    quotaUsedPercent: number;
    quotaRemainingFormatted: string;
  };
  counts: {
    customers: number;
    subscriptions: number;
    payments: number;
    auditLogs: number;
    plans: number;
  };
  tables: Array<{ tableName: string; totalBytes: number; totalFormatted: string }>;
  limits: {
    storageLimitMb: number;
    maxComputeUnits: number;
    autoSuspendMinutes: number;
    maxPooledConnections: number;
    pitrRetentionHours: number;
  };
}

interface CompressionResult {
  originalSizeBytes: number;
  deflate: { compressedSizeBytes: number; savingsPercent: number; durationUs: number };
  gzip: { compressedSizeBytes: number; savingsPercent: number; durationUs: number };
  toastComparison: { toastStrategy: string; recommendation: string };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function QuotaBar({ percent }: { percent: number }) {
  const pct = Math.min(100, Math.max(0, percent));
  const color =
    pct >= 90
      ? 'bg-red-500'
      : pct >= 70
      ? 'bg-amber-500'
      : 'bg-emerald-500';
  return (
    <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-700 ${color}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function StatCard({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 rounded-xl p-3 text-center">
      <p className="text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wide font-medium">
        {label}
      </p>
      <p className="text-lg font-black text-slate-900 dark:text-slate-100 mt-0.5">
        {value}
      </p>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function SettingsModule() {
  // Settings state
  const [settings, setSettings] = useState<SaaSSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Storage monitoring state
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [storageLoading, setStorageLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);

  // Compression benchmark state
  const [benchmarkResult, setBenchmarkResult] = useState<CompressionResult | null>(null);
  const [benchmarking, setBenchmarking] = useState(false);

  // Prune state
  const [pruning, setPruning] = useState<number | null>(null);
  const [pruneResult, setPruneResult] = useState<string | null>(null);

  // ── Load settings ──────────────────────────────────────────────────────────
  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getSettings();
      setSettings(res.settings);
    } catch (err) {
      console.error('Failed to load settings:', err);
    } finally {
      setLoading(false);
    }
  };

  // ── Load storage stats ─────────────────────────────────────────────────────
  const loadStorageStats = useCallback(async () => {
    setStorageLoading(true);
    setStorageError(null);
    try {
      const res = await adminApi.getStorageStats();
      setStorageStats(res.stats as unknown as StorageStats);
    } catch (err: any) {
      setStorageError(err.message || 'Failed to load storage stats');
    } finally {
      setStorageLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
    loadStorageStats();
  }, [loadStorageStats]);

  // ── Save settings ──────────────────────────────────────────────────────────
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await adminApi.updateSettings(settings);
      setSettings(res.settings);
      setFeedback('SaaS Platform settings successfully updated!');
      setTimeout(() => setFeedback(null), 3000);
    } catch (err: any) {
      alert(`Save failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  // ── Compression benchmark ──────────────────────────────────────────────────
  const runBenchmark = async () => {
    setBenchmarking(true);
    setBenchmarkResult(null);
    try {
      const res = await adminApi.runCompressionBenchmark();
      setBenchmarkResult(res.benchmark);
    } catch (err: any) {
      alert(`Benchmark failed: ${err.message}`);
    } finally {
      setBenchmarking(false);
    }
  };

  // ── Prune audit logs ───────────────────────────────────────────────────────
  const handlePrune = async (days: number) => {
    if (
      !confirm(
        `Permanently delete all audit log entries older than ${days} days? This cannot be undone.`
      )
    )
      return;
    setPruning(days);
    setPruneResult(null);
    try {
      const res = await adminApi.pruneAuditLogs(days);
      const deleted = (res as any)?.result?.deletedCount ?? (res as any)?.result?.deleted ?? '?';
      setPruneResult(`✓ Deleted ${deleted} audit log entries older than ${days} days.`);
      // Refresh storage stats after pruning
      await loadStorageStats();
    } catch (err: any) {
      setPruneResult(`✗ Prune failed: ${err.message}`);
    } finally {
      setPruning(null);
    }
  };

  // ── Loading gate ───────────────────────────────────────────────────────────
  if (loading || !settings) {
    return (
      <div className="py-24 text-center text-slate-400 text-xs">
        <RefreshCw size={24} className="animate-spin text-orange-500 mx-auto mb-2" />
        Loading SaaS platform configuration...
      </div>
    );
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4 max-w-3xl">
      {/* Header */}
      <div>
        <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Settings size={22} className="text-orange-500" />
          <span>SaaS Platform Configuration</span>
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Global subscription policies, payment gateway credentials, branding, and database monitoring
        </p>
      </div>

      {/* ── 0. Database Storage Monitoring ───────────────────────────────────── */}
      <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Database size={16} className="text-violet-500" />
            <span>Database Storage Monitoring</span>
          </h2>
          <button
            onClick={loadStorageStats}
            disabled={storageLoading}
            className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-orange-500 transition"
          >
            <RefreshCw size={12} className={storageLoading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {storageLoading ? (
          <div className="py-6 text-center text-xs text-slate-400">
            <RefreshCw size={18} className="animate-spin text-violet-400 mx-auto mb-2" />
            Loading database metrics...
          </div>
        ) : storageError ? (
          <div className="flex items-center gap-2 text-xs text-red-500 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 rounded-xl p-3">
            <AlertTriangle size={14} />
            <span>{storageError}</span>
          </div>
        ) : storageStats ? (
          <div className="space-y-4">
            {/* Engine & Connection Badge */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                Storage Engine:
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide ${
                  storageStats.databaseEngine === 'postgresql'
                    ? 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300'
                    : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                }`}
              >
                <HardDrive size={10} />
                {storageStats.databaseEngine === 'postgresql' ? 'Neon PostgreSQL' : 'JSON File Store'}
              </span>
              {storageStats.connection.connected ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                  <CheckCircle2 size={10} />
                  Online
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">
                  <XCircle size={10} />
                  Fallback Mode
                </span>
              )}
            </div>

            {/* Neon Quota Gauge */}
            {storageStats.databaseEngine === 'postgresql' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">
                    Neon Free Tier Storage
                  </span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {storageStats.storage.usedFormatted} / {storageStats.limits.storageLimitMb} MB
                    <span
                      className={`ml-1.5 ${
                        storageStats.storage.quotaUsedPercent >= 90
                          ? 'text-red-500'
                          : storageStats.storage.quotaUsedPercent >= 70
                          ? 'text-amber-500'
                          : 'text-emerald-500'
                      }`}
                    >
                      ({storageStats.storage.quotaUsedPercent.toFixed(1)}%)
                    </span>
                  </span>
                </div>
                <QuotaBar percent={storageStats.storage.quotaUsedPercent} />
                <p className="text-[10px] text-slate-400 dark:text-slate-500">
                  {storageStats.storage.quotaRemainingFormatted} remaining on Neon free tier
                </p>
              </div>
            )}

            {/* Record Counts */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <StatCard label="Customers" value={storageStats.counts.customers} />
              <StatCard label="Subscriptions" value={storageStats.counts.subscriptions} />
              <StatCard label="Payments" value={storageStats.counts.payments} />
              <StatCard label="Audit Logs" value={storageStats.counts.auditLogs} />
            </div>

            {/* Table Breakdown */}
            {storageStats.tables && storageStats.tables.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <BarChart3 size={12} />
                  Table Breakdown
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-700/50 border border-slate-200 dark:border-slate-700/50 rounded-xl overflow-hidden">
                  {storageStats.tables.map((t) => (
                    <div
                      key={t.tableName}
                      className="flex items-center justify-between px-3 py-2 bg-slate-50/60 dark:bg-slate-900/40 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition text-[11px]"
                    >
                      <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                        {t.tableName}
                      </span>
                      <span className="font-bold text-violet-600 dark:text-violet-400 shrink-0 ml-2">
                        {t.totalFormatted}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}

        {/* ── Compression Benchmark ─────────────────────────────────────────── */}
        <div className="border-t border-slate-100 dark:border-slate-700 pt-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <Cpu size={12} />
              Compression Benchmark
            </p>
            <button
              onClick={runBenchmark}
              disabled={benchmarking}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white text-[11px] font-bold rounded-lg transition"
            >
              {benchmarking ? (
                <RefreshCw size={11} className="animate-spin" />
              ) : (
                <Zap size={11} />
              )}
              {benchmarking ? 'Running…' : 'Run Benchmark'}
            </button>
          </div>
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            Measures deflate / gzip savings % and CPU µs on a sample audit log payload.
            PostgreSQL TOAST handles JSONB / TEXT &gt; 2 KB automatically — application compression applies only to large binary audit snapshots.
          </p>
          {benchmarkResult && (
            <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/40 rounded-xl p-3 space-y-2 text-[11px]">
              <p className="text-[10px] text-slate-500 dark:text-slate-500">
                Original size: {benchmarkResult.originalSizeBytes.toLocaleString()} bytes
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-700 dark:text-slate-300">Deflate</p>
                  <p className="text-slate-600 dark:text-slate-400">
                    Savings:{' '}
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {benchmarkResult.deflate.savingsPercent.toFixed(1)}%
                    </span>
                  </p>
                  <p className="text-slate-500">
                    CPU: {benchmarkResult.deflate.durationUs.toFixed(0)} µs
                  </p>
                </div>
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-700 dark:text-slate-300">Gzip</p>
                  <p className="text-slate-600 dark:text-slate-400">
                    Savings:{' '}
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {benchmarkResult.gzip.savingsPercent.toFixed(1)}%
                    </span>
                  </p>
                  <p className="text-slate-500">
                    CPU: {benchmarkResult.gzip.durationUs.toFixed(0)} µs
                  </p>
                </div>
              </div>
              {benchmarkResult.toastComparison?.recommendation && (
                <p className="text-slate-600 dark:text-slate-400 border-t border-slate-200 dark:border-slate-700/50 pt-2">
                  <span className="font-bold">Recommendation:</span>{' '}
                  {benchmarkResult.toastComparison.recommendation}
                </p>
              )}
              {benchmarkResult.toastComparison?.toastStrategy && (
                <p className="text-[10px] text-slate-500 dark:text-slate-500 italic">
                  TOAST strategy: {benchmarkResult.toastComparison.toastStrategy}
                </p>
              )}
            </div>
          )}
        </div>

        {/* ── Audit Log Pruner ──────────────────────────────────────────────── */}
        <div className="border-t border-slate-100 dark:border-slate-700 pt-3 space-y-2">
          <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
            <Trash2 size={12} />
            Audit Log Retention — Prune Old Entries
          </p>
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            Permanently deletes audit log entries older than the selected threshold.
            Only Super Admin can perform this action.
          </p>
          <div className="flex flex-wrap gap-2">
            {[180, 90, 30].map((days) => (
              <button
                key={days}
                onClick={() => handlePrune(days)}
                disabled={pruning !== null}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 dark:bg-red-900/20 hover:bg-red-100 dark:hover:bg-red-900/40 disabled:opacity-60 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800/40 text-[11px] font-bold rounded-lg transition"
              >
                {pruning === days ? (
                  <RefreshCw size={11} className="animate-spin" />
                ) : (
                  <Trash2 size={11} />
                )}
                {pruning === days ? 'Pruning…' : `Prune > ${days} Days`}
              </button>
            ))}
          </div>
          {pruneResult && (
            <p
              className={`text-[11px] px-3 py-2 rounded-lg border ${
                pruneResult.startsWith('✓')
                  ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/40'
                  : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800/40'
              }`}
            >
              {pruneResult}
            </p>
          )}
        </div>
      </div>

      {/* ── Feedback Banner ───────────────────────────────────────────────────── */}
      {feedback && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs rounded-xl flex items-center gap-2">
          <Check size={16} />
          <span>{feedback}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4 text-xs">
        {/* ── 1. General Branding ───────────────────────────────────────────── */}
        <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
            <Globe size={16} className="text-orange-500" />
            <span>Platform Branding &amp; Support</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label mb-1">SaaS Application Name</label>
              <input
                type="text"
                value={settings.saasName || ''}
                onChange={(e) => setSettings({ ...settings, saasName: e.target.value })}
                className="input text-xs"
                required
              />
            </div>
            <div>
              <label className="label mb-1">Support Contact Email</label>
              <input
                type="email"
                value={settings.supportEmail || ''}
                onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                className="input text-xs"
                required
              />
            </div>
          </div>
        </div>

        {/* ── 2. Subscription Lifecycle Policies ───────────────────────────── */}
        <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
            <Shield size={16} className="text-blue-500" />
            <span>Trial &amp; Grace Period Policies</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label mb-1">Default Trial Days</label>
              <input
                type="number"
                value={settings.defaultTrialDays || 14}
                onChange={(e) =>
                  setSettings({ ...settings, defaultTrialDays: parseInt(e.target.value, 10) || 14 })
                }
                className="input text-xs"
                required
              />
            </div>
            <div>
              <label className="label mb-1">Offline Grace Period (Days)</label>
              <input
                type="number"
                value={settings.defaultGraceDays || 7}
                onChange={(e) =>
                  setSettings({ ...settings, defaultGraceDays: parseInt(e.target.value, 10) || 7 })
                }
                className="input text-xs"
                required
              />
            </div>
            <div>
              <label className="label mb-1">System Timezone</label>
              <input
                type="text"
                value={settings.timezone || 'Asia/Kolkata'}
                onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                className="input text-xs"
                required
              />
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700/40 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
            <p className="font-bold text-slate-700 dark:text-slate-300">
              Local-First Business Data Guarantee:
            </p>
            <p>
              When a customer's subscription and grace period expire, their locally stored business
              records (sales, expenses, stock in IndexedDB and SQLite) are{' '}
              <strong>NEVER locked or deleted</strong>. The application remains accessible in safe
              Read-Only mode.
            </p>
          </div>
        </div>

        {/* ── 3. Razorpay Payment Gateway ───────────────────────────────────── */}
        <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
            <CreditCard size={16} className="text-emerald-500" />
            <span>Razorpay Payment Gateway</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label mb-1">Razorpay Key ID</label>
              <input
                type="text"
                value={settings.razorpayKeyId || ''}
                onChange={(e) => setSettings({ ...settings, razorpayKeyId: e.target.value })}
                placeholder="rzp_test_..."
                className="input text-xs font-mono"
              />
            </div>
            <div className="flex items-center pt-5">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.razorpayEnabled !== false}
                  onChange={(e) => setSettings({ ...settings, razorpayEnabled: e.target.checked })}
                  className="rounded text-orange-600"
                />
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  Enable Razorpay Online Checkout
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* ── Submit ────────────────────────────────────────────────────────── */}
        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 bg-orange-600 hover:bg-orange-500 active:scale-95 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 shadow-lg shadow-orange-600/20 text-xs"
        >
          {saving ? (
            <>
              <RefreshCw size={15} className="animate-spin" />
              <span>Saving Configuration...</span>
            </>
          ) : (
            <>
              <Save size={15} />
              <span>Save SaaS Settings</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
}
