import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import {
  CreditCard,
  CalendarPlus,
  RefreshCw,
  History,
  X,
} from 'lucide-react';
import { SaaSSubscription } from '../../../shared/src/types';

interface Props {
  onExtendSubModal: (sub: SaaSSubscription) => void;
}

export function SubscriptionsModule({ onExtendSubModal }: Props) {
  const [subscriptions, setSubscriptions] = useState<SaaSSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedHistorySub, setSelectedHistorySub] = useState<SaaSSubscription | null>(null);

  const loadSubscriptions = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getSubscriptions(statusFilter);
      setSubscriptions(res.subscriptions || []);
    } catch (err) {
      console.error('Failed to load subscriptions:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSubscriptions();
  }, [statusFilter]);

  const handleToggleSuspend = async (sub: SaaSSubscription) => {
    const suspend = sub.status !== 'suspended';
    try {
      await adminApi.suspendSubscription(sub.id, suspend, suspend ? 'Suspended by admin' : 'Reactivated by admin');
      await loadSubscriptions();
    } catch (err: any) {
      console.error('Suspension update failed:', err.message);
    }
  };

  const handleCancelSub = async (sub: SaaSSubscription) => {
    const reason = window.prompt(`Are you sure you want to cancel ${sub.customerName}'s subscription? Enter cancellation reason:`);
    if (reason === null) return;

    try {
      await adminApi.cancelSubscription(sub.id, reason);
      await loadSubscriptions();
      alert('Subscription cancelled successfully.');
    } catch (err: any) {
      alert(`Cancellation failed: ${err.message}`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <CreditCard size={22} className="text-orange-500" />
            <span>Subscription Lifecycle Management</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track active billing cycles, trials, grace periods, and lifecycle audit events
          </p>
        </div>
      </div>

      {/* Filter Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { label: 'All', value: '' },
          { label: 'Active', value: 'active' },
          { label: 'Trialing', value: 'trialing' },
          { label: 'Past Due', value: 'past_due' },
          { label: 'Expired', value: 'expired' },
          { label: 'Cancelled', value: 'cancelled' },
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

      {/* Table */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            <RefreshCw size={20} className="animate-spin text-orange-500 mx-auto mb-2" />
            Loading subscription lifecycle data...
          </div>
        ) : subscriptions.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            No subscriptions found matching selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Subscriber</th>
                  <th className="py-3 px-4">Plan / Tier</th>
                  <th className="py-3 px-4">Billing Rate</th>
                  <th className="py-3 px-4">Current Period End</th>
                  <th className="py-3 px-4">Grace Window End</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {subscriptions.map((sub) => {
                  const isExpiringSoon =
                    new Date(sub.currentPeriodEnd).getTime() <= Date.now() + 7 * 86400000;
                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20 transition">
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                        <div>{sub.customerName}</div>
                        <div className="text-[11px] text-slate-400 font-normal">{sub.customerEmail}</div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200">
                        {sub.planName}
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                        {sub.billingInterval === 'free_trial' ? (
                          <span className="text-amber-500">Free Trial</span>
                        ) : (
                          <span>₹{sub.amount} <span className="text-[10px] text-slate-400 font-normal">/{sub.billingInterval}</span></span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className={`font-semibold ${isExpiringSoon ? 'text-amber-500' : 'text-slate-700 dark:text-slate-300'}`}>
                          {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-400">
                        {new Date(sub.gracePeriodEnd).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                            sub.status === 'active'
                              ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                              : sub.status === 'trialing'
                              ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                              : sub.status === 'past_due'
                              ? 'bg-orange-500/10 text-orange-500 border border-orange-500/20'
                              : 'bg-red-500/10 text-red-500 border border-red-500/20'
                          }`}
                        >
                          {sub.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => onExtendSubModal(sub)}
                            className="px-2.5 py-1 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 active:scale-95"
                            title="Extend Subscription Expiry"
                          >
                            <CalendarPlus size={13} />
                            <span>Extend</span>
                          </button>
                          <button
                            onClick={() => setSelectedHistorySub(sub)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition"
                            title="View Lifecycle Audit Log"
                          >
                            <History size={14} />
                          </button>
                          {sub.status !== 'cancelled' && (
                            <button
                              onClick={() => handleToggleSuspend(sub)}
                              className="px-2 py-1 text-amber-500 hover:bg-amber-500/10 rounded-lg text-xs font-bold transition"
                              title={sub.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                            >
                              {sub.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                            </button>
                          )}
                          {sub.status !== 'cancelled' && (
                            <button
                              onClick={() => handleCancelSub(sub)}
                              className="px-2 py-1 text-red-500 hover:bg-red-500/10 rounded-lg text-xs font-bold transition"
                              title="Cancel Subscription"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Lifecycle History Modal ────────────────────────────────────────── */}
      {selectedHistorySub && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  Lifecycle History: {selectedHistorySub.customerName}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Plan: {selectedHistorySub.planName} • Subscription ID: {selectedHistorySub.id}
                </p>
              </div>
              <button
                onClick={() => setSelectedHistorySub(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {(selectedHistorySub.history || []).length === 0 ? (
                <p className="text-center py-6 text-slate-400">No lifecycle events recorded.</p>
              ) : (
                selectedHistorySub.history.slice().reverse().map((ev, i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 space-y-1"
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-orange-500">{ev.action}</span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(ev.timestamp).toLocaleString()}
                      </span>
                    </div>
                    {ev.note && <p className="text-slate-600 dark:text-slate-300">{ev.note}</p>}
                    <div className="text-[10px] text-slate-400">
                      Actor: <span className="font-semibold text-slate-300">{ev.actor}</span>
                      {ev.fromStatus && ev.toStatus && ` (${ev.fromStatus} → ${ev.toStatus})`}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-end">
              <button
                onClick={() => setSelectedHistorySub(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
