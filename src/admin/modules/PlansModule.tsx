import { useState } from 'react';
import { adminApi } from '../api';
import {
  Tag,
  Plus,
  Check,
  Edit3,
  Archive,
  Smartphone,
  CheckCircle2,
  X,
  AlertTriangle,
} from 'lucide-react';
import { SaaSPlan } from '../../../shared/src/types';
import { AppDialog, DialogType } from '../../components/AppDialog';

interface Props {
  plans: SaaSPlan[];
  onRefresh: () => void;
}

const ALL_FEATURES = [
  { key: 'sales_counter', label: 'Sales Counter & Invoicing (Free)' },
  { key: 'stock_management', label: 'Live Stock & Bird Estimates (Free)' },
  { key: 'expenses', label: 'Expense Logger with Categories (Free)' },
  { key: 'daily_briefing', label: 'Morning Daily Rate Briefing (Free)' },
  { key: 'reports_basic', label: 'Basic Sales Reports (Free)' },
  { key: 'date_filters_30d', label: '30-Day Report Filter (Basic+)' },
  { key: 'date_filters_custom', label: 'Custom Date Range Reports (Basic+)' },
  { key: 'export_data', label: 'JSON Backup Export (Basic+)' },
  { key: 'scheduled_backups', label: 'Automated Scheduled Email Backups (Basic+)' },
  { key: 'reports_advanced', label: 'Advanced Profit & Payment Breakdown (Advanced+)' },
  { key: 'profit_loss_analytics', label: 'Profit & Loss Margin Analytics (Advanced+)' },
  { key: 'multi_device', label: 'Multi-Device Support (Advanced+)' },
  { key: 'priority_support', label: 'Priority WhatsApp / Phone Support (Premium)' },
  { key: 'all', label: 'All Platform Features (Premium)' },
];

export function PlansModule({ plans, onRefresh }: Props) {
  const [editingPlan, setEditingPlan] = useState<Partial<SaaSPlan> | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Standardized AppDialog state
  const [dialog, setDialog] = useState<{
    visible: boolean;
    type?: DialogType;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm?: () => void;
    onCancel?: () => void;
  }>({ visible: false, title: '', message: '' });

  const showDialog = (
    title: string,
    message: string,
    type: DialogType = 'info',
    onConfirm?: () => void
  ) => {
    setDialog({
      visible: true,
      title,
      message,
      type,
      confirmLabel: onConfirm ? (type === 'destructive' ? 'Yes, Archive' : 'Confirm') : 'OK',
      cancelLabel: onConfirm ? 'Cancel' : undefined,
      onConfirm: onConfirm
        ? () => {
            setDialog(prev => ({ ...prev, visible: false }));
            onConfirm();
          }
        : undefined,
    });
  };
  const closeDialog = () => setDialog(prev => ({ ...prev, visible: false }));

  const handleOpenCreate = () => {
    setIsNew(true);
    setEditingPlan({
      name: '',
      slug: '',
      description: '',
      monthlyPrice: 499,
      yearlyPrice: 4999,
      trialDays: 0,
      billingInterval: 'monthly',
      maxDevices: 2,
      features: ['sales_counter', 'stock_management', 'expenses', 'daily_briefing'],
      entitlements: {},
      displayOrder: plans.length + 1,
      isActive: true,
    });
  };

  const handleOpenEdit = (plan: SaaSPlan) => {
    setIsNew(false);
    setEditingPlan({ ...plan });
  };

  const handleToggleFeature = (featureKey: string) => {
    if (!editingPlan) return;
    const current = editingPlan.features || [];
    const updated = current.includes(featureKey)
      ? current.filter((f) => f !== featureKey)
      : [...current, featureKey];
    setEditingPlan({ ...editingPlan, features: updated });
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan || !editingPlan.name || !editingPlan.slug) {
      setError('Plan name and slug are required');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (isNew) {
        await adminApi.createPlan(editingPlan);
      } else if (editingPlan.id) {
        await adminApi.updatePlan(editingPlan.id, editingPlan);
      }
      setEditingPlan(null);
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Failed to save plan');
    } finally {
      setSaving(false);
    }
  };

  const handleArchivePlan = async (plan: SaaSPlan) => {
    showDialog(
      'Archive Plan',
      `Archive "${plan.name}"? Existing subscribers keep their plan, but new customers cannot subscribe to it.`,
      'destructive',
      async () => {
        try {
          await adminApi.archivePlan(plan.id);
          onRefresh();
          showDialog('Plan Archived', `"${plan.name}" has been archived.`, 'success');
        } catch (err: any) {
          showDialog('Archive Failed', err.message || 'Could not archive plan', 'error');
        }
      }
    );
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Tag size={22} className="text-orange-500" />
            <span>Subscription Plans & Pricing</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Define plan tiers, monthly/yearly pricing, and configurable feature entitlements
          </p>
        </div>

        <button
          onClick={handleOpenCreate}
          className="px-3.5 py-2 bg-orange-600 hover:bg-orange-500 active:scale-95 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm self-start sm:self-auto"
        >
          <Plus size={15} />
          <span>Create New Plan</span>
        </button>
      </div>

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {plans.map((plan) => (
          <div
            key={plan.id}
            className={`rounded-2xl border p-5 flex flex-col justify-between shadow-sm transition ${
              plan.isActive && !plan.isArchived
                ? 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700/60'
                : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-70'
            }`}
          >
            <div className="space-y-3">
              {/* Header Badges */}
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded text-slate-600 dark:text-slate-300">
                  {plan.slug}
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                    plan.isArchived
                      ? 'bg-slate-200 text-slate-600'
                      : plan.isActive
                      ? 'bg-emerald-500/10 text-emerald-500'
                      : 'bg-amber-500/10 text-amber-500'
                  }`}
                >
                  {plan.isArchived ? 'Archived' : plan.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>

              {/* Title & Description */}
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {plan.name}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                  {plan.description || 'No description provided'}
                </p>
              </div>

              {/* Price */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60">
                {plan.billingInterval === 'free_trial' ? (
                  <div className="text-xl font-black text-slate-900 dark:text-slate-100">
                    Free Trial <span className="text-xs font-normal text-slate-400">({plan.trialDays} days)</span>
                  </div>
                ) : (
                  <div>
                    <div className="text-2xl font-black text-slate-900 dark:text-slate-100">
                      ₹{plan.monthlyPrice} <span className="text-xs font-normal text-slate-400">/mo</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      or ₹{plan.yearlyPrice} /yr (billed annually)
                    </div>
                  </div>
                )}
              </div>

              {/* Device Limit & Subscriber Count */}
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-1.5">
                  <Smartphone size={13} className="text-slate-400" />
                  <span>Max Devices: <strong>{plan.maxDevices || 1}</strong></span>
                </div>
                <span className="text-[11px] font-bold bg-blue-500/10 text-blue-500 px-2 py-0.5 rounded-full">
                  {(plan as any).activeSubscriberCount ?? 0} active / {(plan as any).subscriberCount ?? 0} total
                </span>
              </div>

              {/* Feature Checklist */}
              <div className="space-y-1.5 pt-2">
                <span className="text-[10px] uppercase font-bold text-slate-400">Included Features:</span>
                {(plan.features || []).map((f) => (
                  <div key={f} className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                    <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />
                    <span className="capitalize">{f.replace(/_/g, ' ')}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-4 mt-4 border-t border-slate-100 dark:border-slate-700/60">
              <button
                onClick={() => handleOpenEdit(plan)}
                className="flex-1 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1"
              >
                <Edit3 size={13} />
                <span>Edit</span>
              </button>
              {!plan.isArchived && (
                <button
                  onClick={() => handleArchivePlan(plan)}
                  className="p-1.5 text-red-500 hover:bg-red-500/10 rounded-lg transition"
                  title="Archive Plan"
                >
                  <Archive size={14} />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* ── Create / Edit Plan Modal ───────────────────────────────────────── */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                {isNew ? 'Create Subscription Plan' : `Edit Plan: ${editingPlan.name}`}
              </h3>
              <button
                onClick={() => setEditingPlan(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
              >
                <X size={18} />
              </button>
            </div>

            {error && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl flex items-center gap-2">
                <AlertTriangle size={15} />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSavePlan} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label mb-1">Plan Name</label>
                  <input
                    type="text"
                    value={editingPlan.name || ''}
                    onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                    placeholder="e.g. Starter Stall"
                    className="input text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="label mb-1">Slug (Identifier)</label>
                  <input
                    type="text"
                    value={editingPlan.slug || ''}
                    onChange={(e) => setEditingPlan({ ...editingPlan, slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '_') })}
                    placeholder="starter-stall"
                    className="input text-xs"
                    required
                    disabled={!isNew}
                  />
                </div>
              </div>

              <div>
                <label className="label mb-1">Description</label>
                <input
                  type="text"
                  value={editingPlan.description || ''}
                  onChange={(e) => setEditingPlan({ ...editingPlan, description: e.target.value })}
                  placeholder="Target customer profile and value proposition..."
                  className="input text-xs"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="label mb-1">Monthly (₹)</label>
                  <input
                    type="number"
                    value={editingPlan.monthlyPrice || 0}
                    onChange={(e) => setEditingPlan({ ...editingPlan, monthlyPrice: parseFloat(e.target.value) || 0 })}
                    className="input text-xs"
                  />
                </div>
                <div>
                  <label className="label mb-1">Yearly (₹)</label>
                  <input
                    type="number"
                    value={editingPlan.yearlyPrice || 0}
                    onChange={(e) => setEditingPlan({ ...editingPlan, yearlyPrice: parseFloat(e.target.value) || 0 })}
                    className="input text-xs"
                  />
                </div>
                <div>
                  <label className="label mb-1">Max Devices</label>
                  <input
                    type="number"
                    value={editingPlan.maxDevices || 1}
                    onChange={(e) => setEditingPlan({ ...editingPlan, maxDevices: parseInt(e.target.value, 10) || 1 })}
                    className="input text-xs"
                  />
                </div>
              </div>

              {/* Feature Entitlement Checkbox Grid */}
              <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                <label className="label mb-1">Feature Entitlements</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALL_FEATURES.map((feat) => {
                    const checked = (editingPlan.features || []).includes(feat.key);
                    return (
                      <button
                        type="button"
                        key={feat.key}
                        onClick={() => handleToggleFeature(feat.key)}
                        className={`p-2 rounded-xl border text-left flex items-center gap-2 transition ${
                          checked
                            ? 'bg-orange-500/10 border-orange-500 text-orange-600 dark:text-orange-400 font-bold'
                            : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center border ${
                            checked ? 'bg-orange-500 border-orange-500 text-white' : 'border-slate-400'
                          }`}
                        >
                          {checked && <Check size={12} />}
                        </div>
                        <span className="text-[11px]">{feat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPlan.isActive !== false}
                    onChange={(e) => setEditingPlan({ ...editingPlan, isActive: e.target.checked })}
                    className="rounded text-orange-600"
                  />
                  <span className="text-slate-700 dark:text-slate-300 font-bold">Active for new subscriptions</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setEditingPlan(null)}
                  className="py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="py-2.5 bg-orange-600 text-white rounded-xl font-bold"
                >
                  {saving ? 'Saving Plan...' : 'Save Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Standardized AppDialog */}
      <AppDialog
        visible={dialog.visible}
        type={dialog.type}
        title={dialog.title}
        message={dialog.message}
        confirmLabel={dialog.confirmLabel}
        cancelLabel={dialog.cancelLabel}
        onConfirm={dialog.onConfirm || closeDialog}
        onCancel={dialog.onCancel || closeDialog}
      />
    </div>
  );
}

