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
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { SaaSSettings } from '../../../shared/src/types';

export function SettingsModule() {
  const [settings, setSettings] = useState<SaaSSettings | null>(null);
  const [dbHealth, setDbHealth] = useState<{
    engine: string;
    connected: boolean;
    databaseName: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getSettings();
      setSettings(res.settings);
      setDbHealth(res.database || null);
    } catch (err) {
      console.error('Failed to load settings:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await adminApi.updateSettings(settings);
      setSettings(res.settings);
      setFeedback('MongoDB Atlas platform settings updated successfully.');
      setTimeout(() => setFeedback(null), 3000);
    } catch (err: any) {
      setFeedback(`Save failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="py-24 text-center text-slate-400 text-xs">
        <RefreshCw size={24} className="animate-spin text-orange-500 mx-auto mb-2" />
        Loading centralized platform settings...
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div>
        <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Settings size={22} className="text-orange-500" />
          <span>SaaS Platform Configuration</span>
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Centralized subscription lifecycle policies, licensing configuration &amp; MongoDB Atlas health
        </p>
      </div>

      {/* MongoDB Atlas Status */}
      <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Database size={16} className="text-emerald-500" />
            <span>MongoDB Atlas Persistence Status</span>
          </h2>
          <button
            onClick={loadSettings}
            className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-orange-500 transition"
          >
            <RefreshCw size={12} />
            Refresh
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="px-2.5 py-1 rounded-full font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
            {dbHealth?.engine || 'MongoDB Atlas (Mongoose)'}
          </span>
          {dbHealth?.connected ? (
            <span className="inline-flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={14} /> Connected ({dbHealth.databaseName})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-bold text-red-500">
              <XCircle size={14} /> Disconnected
            </span>
          )}
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Strictly isolated SaaS persistence: MongoDB Atlas stores accounts, shops, plans, subscriptions, payments, licenses, devices, and audit logs. Daily shop sales, stock, and expenses remain offline on customer devices.
        </p>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs rounded-xl flex items-center gap-2">
          <Check size={16} />
          <span>{feedback}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4 text-xs">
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

        <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
            <Shield size={16} className="text-blue-500" />
            <span>Trial, Grace &amp; Offline Refresh Policies</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label mb-1">Default Trial Days</label>
              <input
                type="number"
                value={settings.defaultTrialDays || 14}
                onChange={(e) => setSettings({ ...settings, defaultTrialDays: parseInt(e.target.value, 10) || 14 })}
                className="input text-xs"
              />
            </div>
            <div>
              <label className="label mb-1">Offline Grace Period (Days)</label>
              <input
                type="number"
                value={settings.defaultGraceDays || 7}
                onChange={(e) => setSettings({ ...settings, defaultGraceDays: parseInt(e.target.value, 10) || 7 })}
                className="input text-xs"
              />
            </div>
            <div>
              <label className="label mb-1">System Timezone</label>
              <input
                type="text"
                value={settings.timezone || 'Asia/Kolkata'}
                onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                className="input text-xs"
              />
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
            <CreditCard size={16} className="text-emerald-500" />
            <span>Payment Gateway</span>
          </h2>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.razorpayEnabled !== false}
              onChange={(e) => setSettings({ ...settings, razorpayEnabled: e.target.checked })}
              className="rounded text-orange-600"
            />
            <span className="font-bold text-slate-700 dark:text-slate-300">
              Enable Razorpay Online Checkout (when server webhook credentials are configured)
            </span>
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 bg-orange-600 hover:bg-orange-500 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 text-xs"
        >
          <Save size={15} />
          <span>{saving ? 'Saving...' : 'Save Platform Settings'}</span>
        </button>
      </form>
    </div>
  );
}
