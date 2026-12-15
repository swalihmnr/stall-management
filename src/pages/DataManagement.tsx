import { useRef, useState, useEffect } from "react";
import type { useStore } from "../hooks/useStore";
import type { Tab } from "../../shared/src/types";
import {
  Settings, Download, Upload, Trash2, AlertTriangle, Save, Check,
  Mail, Clock, Calendar, RefreshCw, Send, ShieldCheck, History,
  ChevronDown, ChevronUp, Globe, FileText, CreditCard, Shield, ExternalLink
} from "lucide-react";
import type { BackupHistoryItem } from "../../shared/src/types";

type StoreType = ReturnType<typeof useStore>;
interface Props {
  store: StoreType;
  onNavigate?: (tab: Tab) => void;
  onOpenAdmin?: () => void;
}

const LOGO_OPTIONS = ['🐓', '🐔', '🍗', '🥩', '🏪', '🏬', '🔪', '🍳'];

function backupFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const apiSecret = ((import.meta as any).env?.VITE_API_SECRET || '').trim();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  };
  if (apiSecret) {
    headers['x-api-secret'] = apiSecret;
  }
  return fetch(url, { ...options, headers });
}

async function parseJsonSafe(res: Response): Promise<any> {
  const raw = await res.text();
  if (!raw || !raw.trim()) {
    throw new Error(
      `Backup server returned an empty response (HTTP ${res.status}). Make sure your private backup server is running.`
    );
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('<!') || trimmed.startsWith('<html')) {
    throw new Error(
      'Private backup server endpoint (/api/backup) is not available on this host. Disable Private Self-Hosted Server Backup to use local JSON export.'
    );
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error(`Invalid response from backup server (HTTP ${res.status}).`);
  }
}

export function DataManagement({ store, onNavigate, onOpenAdmin }: Props) {
  const {
    sales, expenses, stock,
    shopName, shopLogo,
    exportData, importData, clearAllData,
    updateShopProfile,
  } = store;

  const fileRef = useRef<HTMLInputElement>(null);
  const [showConfirmClear, setShowConfirmClear] = useState(false);
  const [clearSuccessMsg, setClearSuccessMsg] = useState("");
  const [importStatus, setImportStatus] = useState<"" | "success" | "error">("");
  const [importMsg, setImportMsg] = useState("");

  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [pendingCounts, setPendingCounts] = useState<{ sales: number; expenses: number; stock: number } | null>(null);

  const [nameInput, setNameInput] = useState(shopName);
  const [logoInput, setLogoInput] = useState(shopLogo);
  const [profileSaveMsg, setProfileSaveMsg] = useState("");

  // ── Automatic Scheduled Email Backup State ───────────────────────────────
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(false);
  const [backupEmail, setBackupEmail] = useState("");
  const [backupFreq, setBackupFreq] = useState<'daily' | 'weekly'>('daily');
  const [backupTime, setBackupTime] = useState("21:00");
  const [backupDayOfWeek, setBackupDayOfWeek] = useState(0); // 0 = Sunday
  const [backupTz, setBackupTz] = useState("Asia/Kolkata");
  const [backupFormat, setBackupFormat] = useState<'json' | 'zip'>('json');
  const [lastBackupTime, setLastBackupTime] = useState<string | null>(null);
  const [lastBackupStatus, setLastBackupStatus] = useState<string>("idle");
  const [lastBackupMessage, setLastBackupMessage] = useState<string>("");
  const [nextScheduledTime, setNextScheduledTime] = useState<string | null>(null);
  const [backupHistory, setBackupHistory] = useState<BackupHistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  const [isSavingAutoSettings, setIsSavingAutoSettings] = useState(false);
  const [isSendingNow, setIsSendingNow] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [autoBackupFeedback, setAutoBackupFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  // Legacy single-shop Cloud/Email backup server (disabled by default on multi-customer PWA/Vercel)
  const [serverBackupEnabled, setServerBackupEnabled] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem('chicken_stall_enable_server_backup') === 'true' ||
        (import.meta as any).env?.VITE_ENABLE_SERVER_BACKUP === 'true'
      );
    } catch {
      return false;
    }
  });

  // Load server email backup settings on mount ONLY when private server backup is opted-in
  useEffect(() => {
    if (!serverBackupEnabled) return;

    async function loadServerBackupSettings() {
      try {
        const res = await backupFetch('/api/backup/email-settings');
        const data = await parseJsonSafe(res);
        if (res.ok) {
          setAutoBackupEnabled(Boolean(data.enabled));
          setBackupEmail(data.recipientEmail || "");
          setBackupFreq(data.frequency || "daily");
          setBackupTime(data.time || "21:00");
          setBackupDayOfWeek(data.dayOfWeek !== undefined ? data.dayOfWeek : 0);
          setBackupTz(data.timezone || "Asia/Kolkata");
          setBackupFormat(data.format || "json");
          setLastBackupTime(data.lastBackupTime || null);
          setLastBackupStatus(data.lastBackupStatus || "idle");
          setLastBackupMessage(data.lastBackupMessage || "");
          setNextScheduledTime(data.nextScheduledTime || null);
        } else {
          setAutoBackupFeedback({
            type: 'error',
            msg: data?.error || `Backup server returned HTTP ${res.status}`,
          });
        }
      } catch (err: any) {
        console.warn('Could not reach backend email backup settings:', err);
        setAutoBackupFeedback({
          type: 'error',
          msg: err?.message || 'Backup server is offline or unreachable.',
        });
      }
    }

    async function loadBackupHistory() {
      try {
        const res = await backupFetch('/api/backup/history');
        if (res.ok) {
          const data = await parseJsonSafe(res).catch(() => ({}));
          setBackupHistory(data.history || []);
        }
      } catch (err) {
        console.warn('Could not load backup history:', err);
      }
    }

    loadServerBackupSettings();
    loadBackupHistory();
  }, [serverBackupEnabled]);

  const handleToggleServerBackup = (next: boolean) => {
    setServerBackupEnabled(next);
    try {
      localStorage.setItem('chicken_stall_enable_server_backup', next ? 'true' : 'false');
    } catch {}
    if (!next) setAutoBackupFeedback(null);
  };

  const handleSaveAutoBackupSettings = async () => {
    if (backupEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(backupEmail.trim())) {
      setAutoBackupFeedback({ type: 'error', msg: 'Please provide a valid recipient email address.' });
      setTimeout(() => setAutoBackupFeedback(null), 4000);
      return;
    }

    setIsSavingAutoSettings(true);
    try {
      const res = await backupFetch('/api/backup/email-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: autoBackupEnabled,
          recipientEmail: backupEmail.trim(),
          frequency: backupFreq,
          time: backupTime,
          dayOfWeek: backupDayOfWeek,
          timezone: backupTz,
          format: backupFormat,
        }),
      });

      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data.error || 'Failed to save settings');

      setAutoBackupFeedback({ type: 'success', msg: 'Automatic email backup configuration saved & scheduled!' });
      if (data.settings?.nextScheduledTime) {
        setNextScheduledTime(data.settings.nextScheduledTime);
      }
    } catch (err: any) {
      setAutoBackupFeedback({ type: 'error', msg: err.message || 'Error saving backup settings' });
    } finally {
      setIsSavingAutoSettings(false);
      setTimeout(() => setAutoBackupFeedback(null), 4000);
    }
  };

  const handleSendTestBackup = async () => {
    if (!backupEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(backupEmail.trim())) {
      setAutoBackupFeedback({ type: 'error', msg: 'Please enter a valid recipient email before sending a test.' });
      setTimeout(() => setAutoBackupFeedback(null), 4000);
      return;
    }

    setIsSendingTest(true);
    try {
      const res = await backupFetch('/api/backup/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: backupEmail.trim() }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to send test email');

      if (!data.success || data.emailSent === false) {
        setAutoBackupFeedback({
          type: 'error',
          msg: data.message || 'Backup file generated, but email delivery failed or is not configured.',
        });
      } else {
        setAutoBackupFeedback({ type: 'success', msg: `✓ ${data.message}` });
      }
      // Refresh history
      const histRes = await backupFetch('/api/backup/history');
      if (histRes.ok) {
        const histData = await parseJsonSafe(histRes).catch(() => ({}));
        setBackupHistory(histData.history || []);
      }
    } catch (err: any) {
      setAutoBackupFeedback({ type: 'error', msg: err.message || 'Error sending test email' });
    } finally {
      setIsSendingTest(false);
      setTimeout(() => setAutoBackupFeedback(null), 6000);
    }
  };

  const handleSendBackupNow = async () => {
    if (backupEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(backupEmail.trim())) {
      setAutoBackupFeedback({ type: 'error', msg: 'Please enter a valid recipient email address.' });
      setTimeout(() => setAutoBackupFeedback(null), 4000);
      return;
    }

    setIsSendingNow(true);
    try {
      // 1. Offline-first: synchronize latest local records & shop profile to server first
      try {
        await backupFetch('/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sales,
            expenses,
            stock,
            queue: [],
            shopName,
            shopLogo,
          }),
        });
      } catch (syncErr) {
        console.warn('Sync failed before backup trigger, attempting backup with available store:', syncErr);
      }

      // 2. Trigger server backup execution and email dispatch
      const res = await backupFetch('/api/backup/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(backupEmail.trim() ? { email: backupEmail.trim() } : {}),
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data.message || data.error || 'Backup execution failed');

      setLastBackupTime(new Date().toISOString());
      setLastBackupStatus(data.success ? 'success' : 'failed');
      setLastBackupMessage(data.message || '');

      if (!data.success || data.emailSent === false) {
        setAutoBackupFeedback({
          type: 'error',
          msg: data.message || 'Backup archive generated on server, but email could not be delivered.',
        });
      } else {
        setAutoBackupFeedback({ type: 'success', msg: `✓ ${data.message}` });
      }

      // Refresh history
      const histRes = await backupFetch('/api/backup/history');
      if (histRes.ok) {
        const histData = await parseJsonSafe(histRes).catch(() => ({}));
        setBackupHistory(histData.history || []);
      }
    } catch (err: any) {
      setAutoBackupFeedback({ type: 'error', msg: err.message || 'Failed to trigger backup' });
    } finally {
      setIsSendingNow(false);
      setTimeout(() => setAutoBackupFeedback(null), 6000);
    }
  };

  useEffect(() => {
    setNameInput(shopName);
    setLogoInput(shopLogo);
  }, [shopName, shopLogo]);

  const totalEntries = sales.length + expenses.length + stock.length;

  const handleSaveShopProfile = async () => {
    await updateShopProfile(nameInput.trim() || 'Chicken Stall', logoInput);
    setProfileSaveMsg("Shop profile saved!");
    setTimeout(() => setProfileSaveMsg(""), 3000);
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const json = JSON.parse(evt.target?.result as string);
        if (!json || typeof json !== "object") throw new Error("File is not a valid JSON backup");
        const sCount = Array.isArray(json.sales) ? json.sales.length : 0;
        const eCount = Array.isArray(json.expenses) ? json.expenses.length : 0;
        const stCount = Array.isArray(json.stock) ? json.stock.length : 0;

        setPendingCounts({ sales: sCount, expenses: eCount, stock: stCount });
        setPendingImportFile(file);
      } catch (err: any) {
        setImportStatus("error");
        setImportMsg(err?.message || "Invalid JSON backup file");
        setTimeout(() => setImportStatus(""), 4000);
      }
    };
    reader.readAsText(file);
    if (fileRef.current) fileRef.current.value = "";
  };

  const confirmImport = async () => {
    if (!pendingImportFile) return;
    try {
      const result = await importData(pendingImportFile);
      setImportStatus("success");
      setImportMsg(`Restored ${result.salesCount} sales, ${result.expensesCount} expenses, and ${result.stockCount} stock records.`);
      setPendingImportFile(null);
      setPendingCounts(null);
    } catch (err: any) {
      setImportStatus("error");
      setImportMsg(err instanceof Error ? err.message : "Import failed");
      setPendingImportFile(null);
    }
    setTimeout(() => setImportStatus(""), 4000);
  };

  const handleExecuteClearAll = async () => {
    await clearAllData();
    setShowConfirmClear(false);
    setClearSuccessMsg("✓ All local data wiped successfully!");
    setTimeout(() => setClearSuccessMsg(""), 3000);
  };

  return (
    <div className="space-y-4 pb-4">
      {/* Toast Notification */}
      {clearSuccessMsg && (
        <div className="bg-emerald-600 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-1.5 animate-in fade-in">
          <Check size={14} />
          <span>{clearSuccessMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Settings size={20} className="text-orange-500" />
            <span>Settings & Data</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Configure shop profile and backups</p>
        </div>
      </div>

      {/* SaaS Subscription & Admin Portal */}
      <div className="card space-y-3 bg-gradient-to-r from-orange-500/10 via-amber-500/10 to-transparent border-orange-300 dark:border-orange-500/30 p-4 rounded-2xl">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-orange-600 text-white rounded-xl shadow-sm">
              <CreditCard size={18} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Subscription & SaaS Plans</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Manage your business tier, billing, and device entitlements</p>
            </div>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-700/50">
            Offline Ready
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('subscription')}
              className="flex-1 min-w-[140px] flex items-center justify-center gap-1.5 py-2 px-3 bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold rounded-xl shadow-sm active:scale-95 transition"
            >
              <CreditCard size={14} />
              <span>View Subscription</span>
            </button>
          )}

          {onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-semibold rounded-xl shadow-sm active:scale-95 transition"
            >
              <Shield size={14} className="text-amber-400" />
              <span>Admin Portal</span>
              <ExternalLink size={12} className="opacity-70" />
            </button>
          )}
        </div>
      </div>

      {/* 1. Shop Identity */}
      <div className="card space-y-3.5 border-orange-200 dark:border-orange-500/20">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-2xl p-1 bg-orange-100 dark:bg-orange-500/20 rounded-xl border border-orange-300 dark:border-orange-500/30">
              {logoInput}
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">Shop Identity</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Stall name and emblem</p>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <div>
            <label className="label mb-1">Stall / Shop Name</label>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. Al-Madina Chicken Stall"
              className="input text-sm"
            />
          </div>

          <div>
            <label className="label mb-1">Logo / Emblem Emoji</label>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {LOGO_OPTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setLogoInput(emoji)}
                  className={`text-xl p-1.5 rounded-lg border transition ${
                    logoInput === emoji
                      ? 'bg-orange-100 dark:bg-orange-500/20 border-orange-500 scale-110 shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-900 border-slate-300 dark:border-slate-700/60 hover:border-slate-400'
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              onClick={handleSaveShopProfile}
              className="bg-orange-600 hover:bg-orange-500 active:scale-95 text-xs text-white font-bold px-4 py-2 rounded-xl transition flex items-center gap-1.5 shadow-sm"
            >
              <Save size={14} />
              <span>Save Shop Profile</span>
            </button>
            {profileSaveMsg && (
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-bold">✓ {profileSaveMsg}</span>
            )}
          </div>
        </div>
      </div>

      {/* 2. Storage Summary */}
      <div className="card space-y-3">
        <h2 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          Browser Local Storage Summary (IndexedDB)
        </h2>
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-slate-50 dark:bg-slate-700/40 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-center">
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{sales.length}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Sales</p>
          </div>
          <div className="bg-slate-50 dark:bg-slate-700/40 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-center">
            <p className="text-2xl font-black text-red-600 dark:text-red-400">{expenses.length}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Expenses</p>
          </div>
          <div className="bg-slate-50 dark:bg-slate-700/40 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-center">
            <p className="text-2xl font-black text-orange-600 dark:text-orange-400">{stock.length}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Stock Days</p>
          </div>
        </div>
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1 pt-1">
          <span>{totalEntries} records stored securely in your browser</span>
          <span className="text-emerald-600 dark:text-emerald-400 font-bold">● Active</span>
        </div>
      </div>

      {/* 3. Manual JSON Export & Restore */}
      <div className="card space-y-3">
        <h2 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
          <Download size={14} />
          <span>Backup & Restore (JSON)</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Download a complete backup JSON file to your device or restore previous records.
        </p>

        <button
          id="export-btn"
          onClick={exportData}
          className="btn-secondary w-full text-xs py-2.5 flex items-center justify-center gap-2"
          disabled={totalEntries === 0}
        >
          <Download size={15} />
          <span>Export Backup File (JSON)</span>
        </button>

        <div>
          <button
            id="import-btn"
            onClick={() => fileRef.current?.click()}
            className="btn-secondary w-full text-xs py-2.5 flex items-center justify-center gap-2"
          >
            <Upload size={15} />
            <span>Restore from Backup JSON</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            onChange={handleFileSelected}
            className="hidden"
            id="import-file-input"
          />
        </div>

        {importStatus === "success" && (
          <p className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">✓ {importMsg}</p>
        )}
        {importStatus === "error" && (
          <p className="text-red-600 dark:text-red-400 text-xs font-bold">✗ {importMsg}</p>
        )}
      </div>

      {/* Modal / Confirmation for Import */}
      {pendingImportFile && pendingCounts && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-orange-500">
              <AlertTriangle size={22} />
              <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">Confirm Backup Restore</h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Found records in <strong>{pendingImportFile.name}</strong>:
            </p>
            <div className="bg-slate-50 dark:bg-slate-900/80 p-3 rounded-xl border border-slate-200 dark:border-slate-700/60 text-xs space-y-1">
              <div className="flex justify-between text-slate-700 dark:text-slate-300">
                <span>Sales:</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">{pendingCounts.sales}</span>
              </div>
              <div className="flex justify-between text-slate-700 dark:text-slate-300">
                <span>Expenses:</span>
                <span className="font-bold text-red-600 dark:text-red-400">{pendingCounts.expenses}</span>
              </div>
              <div className="flex justify-between text-slate-700 dark:text-slate-300">
                <span>Stock Days:</span>
                <span className="font-bold text-orange-600 dark:text-orange-400">{pendingCounts.stock}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                onClick={() => {
                  setPendingImportFile(null);
                  setPendingCounts(null);
                }}
                className="btn-secondary text-xs py-2"
              >
                Cancel
              </button>
              <button
                onClick={confirmImport}
                className="btn-primary text-xs py-2"
              >
                Confirm Restore
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Optional Self-Hosted Server Backup Toggle (disabled by default on customer builds) */}
      <div className="card space-y-2 border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Private Self-Hosted Server Backup (Optional)
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {serverBackupEnabled
                ? 'Enabled — connects to your own local backup server (/api/backup)'
                : 'Disabled — all shop records remain strictly local on this browser'}
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={serverBackupEnabled}
              onChange={(e) => handleToggleServerBackup(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-10 h-5 bg-slate-200 rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600"></div>
          </label>
        </div>
      </div>

      {/* 4b. Automatic Scheduled Email Backup (only when private server mode enabled) */}
      {serverBackupEnabled && (
      <div className="card space-y-4 border-blue-200 dark:border-blue-900/40">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-100 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 rounded-xl">
              <Mail size={18} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Automatic Scheduled Email Backup
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Automatically archive business data to your inbox
              </p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={autoBackupEnabled}
              onChange={(e) => setAutoBackupEnabled(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600"></div>
          </label>
        </div>

        {autoBackupFeedback && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 animate-in fade-in ${
              autoBackupFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
            }`}
          >
            {autoBackupFeedback.type === 'success' ? <Check size={15} /> : <AlertTriangle size={15} />}
            <span>{autoBackupFeedback.msg}</span>
          </div>
        )}

        <div className="space-y-3 pt-1">
          {/* Recipient Email */}
          <div>
            <label className="label mb-1 flex items-center gap-1.5">
              <Mail size={13} className="text-slate-400" />
              <span>Recipient Email Address</span>
            </label>
            <input
              type="email"
              value={backupEmail}
              onChange={(e) => setBackupEmail(e.target.value)}
              placeholder="e.g. owner@chickenstall.com"
              className="input text-sm"
            />
          </div>

          {/* Schedule Controls Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label mb-1 flex items-center gap-1.5">
                <Calendar size={13} className="text-slate-400" />
                <span>Frequency</span>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setBackupFreq('daily')}
                  className={`text-xs py-2 px-3 rounded-xl font-bold transition border ${
                    backupFreq === 'daily'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  Daily
                </button>
                <button
                  type="button"
                  onClick={() => setBackupFreq('weekly')}
                  className={`text-xs py-2 px-3 rounded-xl font-bold transition border ${
                    backupFreq === 'weekly'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  Weekly
                </button>
              </div>
            </div>

            <div>
              <label className="label mb-1 flex items-center gap-1.5">
                <Clock size={13} className="text-slate-400" />
                <span>Backup Time (24h)</span>
              </label>
              <input
                type="time"
                value={backupTime}
                onChange={(e) => setBackupTime(e.target.value)}
                className="input text-sm py-1.5"
              />
            </div>
          </div>

          {backupFreq === 'weekly' && (
            <div>
              <label className="label mb-1">Day of Week</label>
              <select
                value={backupDayOfWeek}
                onChange={(e) => setBackupDayOfWeek(parseInt(e.target.value, 10))}
                className="input text-sm py-1.5"
              >
                <option value={0}>Sunday</option>
                <option value={1}>Monday</option>
                <option value={2}>Tuesday</option>
                <option value={3}>Wednesday</option>
                <option value={4}>Thursday</option>
                <option value={5}>Friday</option>
                <option value={6}>Saturday</option>
              </select>
            </div>
          )}

          {/* Timezone and Format Indicators */}
          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
            <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/60 p-2 rounded-xl border border-slate-200 dark:border-slate-700/60">
              <Globe size={13} className="text-slate-400" />
              <span>Timezone: <strong>{backupTz}</strong></span>
            </div>
            <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/60 p-2 rounded-xl border border-slate-200 dark:border-slate-700/60">
              <FileText size={13} className="text-slate-400" />
              <span>Format: <strong>{backupFormat.toUpperCase()}</strong></span>
            </div>
          </div>

          {/* Next / Last Run Status Banner */}
          <div className="bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-slate-200 dark:border-slate-700/60 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Next Scheduled:</span>
              <span className="font-bold text-blue-600 dark:text-blue-400">
                {autoBackupEnabled && nextScheduledTime
                  ? new Date(nextScheduledTime).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : 'Disabled'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Last Execution:</span>
              <div className="flex items-center gap-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {lastBackupTime
                    ? `${new Date(lastBackupTime).toLocaleDateString()} ${new Date(lastBackupTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : 'Never'}
                </span>
                {lastBackupStatus !== 'idle' && (
                  <span
                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${
                      lastBackupStatus === 'success'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    }`}
                  >
                    {lastBackupStatus}
                  </span>
                )}
              </div>
            </div>
            {lastBackupMessage && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 italic pt-0.5 border-t border-slate-200 dark:border-slate-700/40">
                {lastBackupMessage}
              </p>
            )}
          </div>

          {/* Action Buttons */}
          <div className="space-y-2 pt-1">
            <button
              onClick={handleSaveAutoBackupSettings}
              disabled={isSavingAutoSettings}
              className="btn-primary w-full text-xs py-2.5 flex items-center justify-center gap-2"
            >
              {isSavingAutoSettings ? (
                <RefreshCw size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              <span>Save Backup Schedule</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handleSendTestBackup}
                disabled={isSendingTest || !backupEmail}
                className="btn-secondary text-xs py-2 flex items-center justify-center gap-1.5"
                title="Send a sample email to verify SMTP configuration"
              >
                {isSendingTest ? (
                  <RefreshCw size={13} className="animate-spin" />
                ) : (
                  <ShieldCheck size={13} className="text-blue-500" />
                )}
                <span>Send Test Email</span>
              </button>

              <button
                onClick={handleSendBackupNow}
                disabled={isSendingNow}
                className="btn-secondary text-xs py-2 flex items-center justify-center gap-1.5"
                title="Synchronize latest records and dispatch backup email immediately"
              >
                {isSendingNow ? (
                  <RefreshCw size={13} className="animate-spin" />
                ) : (
                  <Send size={13} className="text-emerald-500" />
                )}
                <span>Send Backup Now</span>
              </button>
            </div>
          </div>

          {/* Backup History Accordion */}
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setShowHistory(!showHistory)}
              className="w-full flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 py-1"
            >
              <div className="flex items-center gap-1.5">
                <History size={14} className="text-slate-400" />
                <span>Backup History & Audit Log ({backupHistory.length})</span>
              </div>
              {showHistory ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {showHistory && (
              <div className="mt-2 space-y-2 animate-in fade-in max-h-60 overflow-y-auto pr-1">
                {backupHistory.length === 0 ? (
                  <p className="text-[11px] text-slate-400 text-center py-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl">
                    No backup records logged yet.
                  </p>
                ) : (
                  backupHistory.map((item) => (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/60 bg-slate-50 dark:bg-slate-800/40 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {new Date(item.timestamp).toLocaleString(undefined, {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </span>
                        <span
                          className={`font-bold px-1.5 py-0.5 rounded text-[10px] uppercase ${
                            item.status === 'success'
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {item.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                        <span>Recipient: {item.recipient}</span>
                        <span className="capitalize">{item.type}</span>
                      </div>
                      {item.fileSize && (
                        <div className="text-slate-400 dark:text-slate-500">
                          Size: {item.fileSize} • Sales: {item.recordCount.sales}, Exp: {item.recordCount.expenses}, Stk: {item.recordCount.stock}
                        </div>
                      )}
                      <p className="text-slate-600 dark:text-slate-300 pt-0.5 border-t border-slate-200 dark:border-slate-700/40 mt-1">
                        {item.message}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* 5. Danger Zone — Clear All Data */}
      <div className="card space-y-3.5 border-red-200 dark:border-red-900/40 bg-red-50/30 dark:bg-red-950/10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
            <Trash2 size={18} />
            <h2 className="text-xs font-bold uppercase tracking-wider">
              Delete All Data (Reset)
            </h2>
          </div>
          <span className="text-[10px] bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400 font-bold px-2 py-0.5 rounded-full border border-red-200 dark:border-red-900/50">
            {totalEntries} records
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Permanently wipe all stored sales, expenses, and stock records from this browser.
        </p>

        {!showConfirmClear ? (
          <button
            id="clear-data-btn"
            onClick={() => setShowConfirmClear(true)}
            className="btn-danger w-full text-xs py-3 flex items-center justify-center gap-2"
            disabled={totalEntries === 0}
          >
            <Trash2 size={16} />
            <span>Clear All Local Data ({totalEntries} records)</span>
          </button>
        ) : (
          <div className="bg-white dark:bg-slate-800 border border-red-300 dark:border-red-500/50 rounded-2xl p-4 space-y-3 shadow-lg animate-in fade-in">
            <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
              <AlertTriangle size={18} />
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Are you sure? This will delete all {totalEntries} local records!
              </p>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              All transactions will be deleted. You cannot undo this unless you have an exported JSON backup.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                id="cancel-clear-btn"
                onClick={() => setShowConfirmClear(false)}
                className="btn-secondary text-xs py-2"
              >
                Cancel
              </button>
              <button
                id="confirm-clear-btn"
                onClick={handleExecuteClearAll}
                className="btn-danger text-xs py-2 font-bold"
              >
                Yes, Delete All
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
