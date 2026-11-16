import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import {
  Users,
  Search,
  Eye,
  CalendarPlus,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  RefreshCw,
  FileEdit,
  X,
} from 'lucide-react';
import { SaaSCustomer, SaaSSubscription, SaaSPayment, SaaSPlan } from '../../../shared/src/types';
import { AppDialog, DialogType } from '../../components/AppDialog';

interface Props {
  onExtendSubModal: (sub: SaaSSubscription) => void;
  plans: SaaSPlan[];
}

export function CustomersModule({ onExtendSubModal, plans }: Props) {
  const [customers, setCustomers] = useState<SaaSCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Modals state
  const [selectedCustomer, setSelectedCustomer] = useState<SaaSCustomer | null>(null);
  const [detailsData, setDetailsData] = useState<{
    customer: SaaSCustomer;
    subscription: SaaSSubscription | null;
    payments: SaaSPayment[];
  } | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Change Plan Modal
  const [changePlanSub, setChangePlanSub] = useState<SaaSSubscription | null>(null);
  const [targetPlanId, setTargetPlanId] = useState('');
  const [targetInterval, setTargetInterval] = useState('monthly');
  const [savingPlanChange, setSavingPlanChange] = useState(false);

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
      confirmLabel: onConfirm ? (type === 'destructive' ? 'Yes, Proceed' : 'Confirm') : 'OK',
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

  // Admin Notes state in modal
  const [adminNotes, setAdminNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSuccess, setNotesSuccess] = useState(false);

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getCustomers(search, statusFilter);
      setCustomers(res.customers || []);
    } catch (err) {
      console.error('Failed to load customers:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      loadCustomers();
    }, 250);
    return () => clearTimeout(t);
  }, [search, statusFilter]);

  const handleOpenDetails = async (c: SaaSCustomer) => {
    setSelectedCustomer(c);
    setAdminNotes(c.adminNotes || '');
    setLoadingDetails(true);
    try {
      const res = await adminApi.getCustomerDetails(c.id);
      setDetailsData(res);
    } catch (err) {
      console.error('Failed to load customer details:', err);
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleToggleStatus = async (c: SaaSCustomer) => {
    const newStatus = c.status === 'active' ? 'suspended' : 'active';
    const isSuspending = newStatus === 'suspended';
    const confirmMsg = isSuspending
      ? `Are you sure you want to suspend ${c.name}'s account? Their existing local business data will remain safe, but their cloud subscription features will pause.`
      : `Reactivate ${c.name}'s account?`;

    showDialog(
      isSuspending ? 'Suspend Customer Account' : 'Reactivate Customer Account',
      confirmMsg,
      isSuspending ? 'destructive' : 'confirm',
      async () => {
        try {
          await adminApi.updateCustomerStatus(c.id, newStatus);
          await loadCustomers();
          if (detailsData && detailsData.customer.id === c.id) {
            setDetailsData({
              ...detailsData,
              customer: { ...detailsData.customer, status: newStatus },
            });
          }
          showDialog('Status Updated', `${c.name}'s status changed to ${newStatus}.`, 'success');
        } catch (err: any) {
          showDialog('Action Failed', err.message || 'Could not update status', 'error');
        }
      }
    );
  };

  const handleSaveNotes = async () => {
    if (!selectedCustomer) return;
    setSavingNotes(true);
    try {
      await adminApi.updateCustomerNotes(selectedCustomer.id, adminNotes);
      setNotesSuccess(true);
      setTimeout(() => setNotesSuccess(false), 2500);
      await loadCustomers();
    } catch (err: any) {
      showDialog('Could Not Save Notes', err.message, 'error');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleChangePlanSubmit = async () => {
    if (!changePlanSub || !targetPlanId) return;
    setSavingPlanChange(true);
    try {
      await adminApi.changeSubscriptionPlan(changePlanSub.id, targetPlanId, targetInterval);
      setChangePlanSub(null);
      await loadCustomers();
      showDialog('Plan Updated', 'Customer plan was successfully changed!', 'success');
    } catch (err: any) {
      showDialog('Plan Change Failed', err.message, 'error');
    } finally {
      setSavingPlanChange(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Users size={22} className="text-orange-500" />
            <span>Customer Account Directory</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            View customer subscriptions, registered devices, and manage access entitlements
          </p>
        </div>
      </div>

      {/* Filter / Search Bar */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3.5 top-3 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by customer name, email, phone, stall, or ID..."
            className="w-full pl-10 pr-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-orange-500 transition"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {[
            { label: 'All', value: '' },
            { label: 'Active', value: 'active' },
            { label: 'Suspended', value: 'suspended' },
          ].map((item) => (
            <button
              key={item.label}
              onClick={() => setStatusFilter(item.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                statusFilter === item.value
                  ? 'bg-orange-600 text-white border-orange-600 shadow-sm'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/60 hover:border-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Customers Table */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            <RefreshCw size={20} className="animate-spin text-orange-500 mx-auto mb-2" />
            Loading customer list...
          </div>
        ) : customers.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            No customer accounts found matching your query.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Customer / Stall</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Current Plan</th>
                  <th className="py-3 px-4">Sub Status</th>
                  <th className="py-3 px-4">Expiry Date</th>
                  <th className="py-3 px-4">Account Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20 transition">
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                      <div>{c.name}</div>
                      <div className="text-[11px] text-slate-400 font-normal">{c.businessName || 'Chicken Stall'}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      <div>{c.email}</div>
                      {c.phone ? <div className="text-[10px] text-slate-400">{c.phone}</div> : null}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded text-[11px] text-slate-700 dark:text-slate-200">
                        {c.currentPlanName || 'Free Trial'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                          c.subscriptionStatus === 'active'
                            ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                            : c.subscriptionStatus === 'trialing'
                            ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                            : 'bg-red-500/10 text-red-500 border border-red-500/20'
                        }`}
                      >
                        {c.subscriptionStatus || 'trialing'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 font-medium">
                      {c.subscriptionExpiry ? new Date(c.subscriptionExpiry).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                          c.status === 'active'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : 'bg-red-500/10 text-red-500'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleOpenDetails(c)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition"
                          title="View Customer Details & History"
                        >
                          <Eye size={15} />
                        </button>
                        <button
                          onClick={() => handleToggleStatus(c)}
                          className={`p-1.5 rounded-lg transition ${
                            c.status === 'active'
                              ? 'text-red-500 hover:bg-red-500/10'
                              : 'text-emerald-500 hover:bg-emerald-500/10'
                          }`}
                          title={c.status === 'active' ? 'Suspend Account' : 'Reactivate Account'}
                        >
                          {c.status === 'active' ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Customer Details Modal ────────────────────────────────────────── */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-2xl w-full p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                  {selectedCustomer.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Customer ID: <code className="text-orange-500 font-mono">{selectedCustomer.id}</code>
                </p>
              </div>
              <button
                onClick={() => setSelectedCustomer(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
              >
                <X size={18} />
              </button>
            </div>

            {loadingDetails ? (
              <div className="py-12 text-center text-slate-400 text-xs">
                <RefreshCw size={20} className="animate-spin text-orange-500 mx-auto mb-2" />
                Loading customer details and entitlements...
              </div>
            ) : detailsData ? (
              <div className="space-y-4 text-xs">
                {/* Info Grid */}
                <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700/40">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-bold">Email</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{detailsData.customer.email}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-bold">Business / Stall</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{detailsData.customer.businessName || 'Chicken Stall'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-bold">Current Subscription</span>
                    <span className="font-bold text-orange-500">{detailsData.subscription?.planName || 'Free Trial'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-bold">Expiry Date</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {detailsData.subscription?.currentPeriodEnd
                        ? new Date(detailsData.subscription.currentPeriodEnd).toLocaleDateString()
                        : '—'}
                    </span>
                  </div>
                </div>

                {/* Subscription Action Buttons */}
                {detailsData.subscription && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => onExtendSubModal(detailsData.subscription!)}
                      className="px-3.5 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-xl font-bold transition flex items-center gap-1.5 shadow-sm text-xs"
                    >
                      <CalendarPlus size={14} />
                      <span>Manually Extend Days</span>
                    </button>
                    <button
                      onClick={() => {
                        setChangePlanSub(detailsData.subscription);
                        setTargetPlanId(detailsData.subscription?.planId || '');
                      }}
                      className="px-3.5 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-bold transition flex items-center gap-1.5 text-xs"
                    >
                      <span>Change Plan</span>
                    </button>
                  </div>
                )}

                {/* Registered Devices */}
                <div className="space-y-1.5">
                  <h4 className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Smartphone size={13} className="text-blue-500" />
                    <span>Registered Devices ({selectedCustomer.devices?.length || 0})</span>
                  </h4>
                  {(!selectedCustomer.devices || selectedCustomer.devices.length === 0) ? (
                    <p className="text-[11px] text-slate-400 italic">No devices registered yet.</p>
                  ) : (
                    <div className="space-y-1">
                      {selectedCustomer.devices.map((d: any) => (
                        <div key={d.deviceId} className="p-2 bg-slate-50 dark:bg-slate-900/40 rounded-lg border border-slate-200 dark:border-slate-700/40 flex justify-between">
                          <span className="font-semibold">{d.deviceName} ({d.platform})</span>
                          <span className="text-slate-400">Last active: {new Date(d.lastActive).toLocaleDateString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Internal Admin Notes */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <label className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <FileEdit size={13} className="text-orange-500" />
                    <span>Internal Admin Notes</span>
                  </label>
                  <textarea
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    placeholder="Add internal notes about this stall owner, payment preferences, support history..."
                    rows={3}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-orange-500"
                  />
                  <div className="flex justify-between items-center">
                    {notesSuccess ? (
                      <span className="text-emerald-500 font-bold text-[11px]">✓ Notes saved</span>
                    ) : <span />}
                    <button
                      onClick={handleSaveNotes}
                      disabled={savingNotes}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-bold text-xs"
                    >
                      {savingNotes ? 'Saving...' : 'Save Notes'}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ── Change Plan Modal ─────────────────────────────────────────────── */}
      {changePlanSub && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
            <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              Change Plan: {changePlanSub.customerName}
            </h3>

            <div>
              <label className="label mb-1 text-xs">Select Target Plan</label>
              <select
                value={targetPlanId}
                onChange={(e) => setTargetPlanId(e.target.value)}
                className="w-full p-2 bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (₹{p.monthlyPrice}/mo)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label mb-1 text-xs">Billing Interval</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTargetInterval('monthly')}
                  className={`py-1.5 rounded-lg text-xs font-bold border ${
                    targetInterval === 'monthly' ? 'bg-orange-600 text-white border-orange-600' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setTargetInterval('yearly')}
                  className={`py-1.5 rounded-lg text-xs font-bold border ${
                    targetInterval === 'yearly' ? 'bg-orange-600 text-white border-orange-600' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Yearly
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={() => setChangePlanSub(null)}
                className="py-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleChangePlanSubmit}
                disabled={savingPlanChange}
                className="py-2 bg-orange-600 text-white rounded-xl font-bold text-xs"
              >
                {savingPlanChange ? 'Updating...' : 'Confirm Change'}
              </button>
            </div>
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

