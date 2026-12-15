import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import {
  CreditCard,
  CalendarPlus,
  RefreshCw,
  History,
  X,
  Search,
} from 'lucide-react';
import { SaaSSubscription, SaaSPlan } from '../../../shared/src/types';
import { PaginationBar } from '../components/PaginationBar';

interface Props {
  plans: SaaSPlan[];
  onExtendSubModal: (sub: SaaSSubscription) => void;
}

export function SubscriptionsModule({ plans, onExtendSubModal }: Props) {
  const [subscriptions, setSubscriptions] = useState<SaaSSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [expiryFrom, setExpiryFrom] = useState('');
  const [expiryTo, setExpiryTo] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 25 | 50 | 100>(25);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });

  const [selectedHistorySub, setSelectedHistorySub] = useState<any | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [reasonDialog, setReasonDialog] = useState<{
    sub: SaaSSubscription;
    action: 'suspend' | 'reactivate' | 'cancel';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadSubscriptions = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getSubscriptions({
        page,
        limit,
        status: statusFilter,
        planId: planFilter,
        search: debouncedSearch,
        expiryFrom,
        expiryTo,
      });
      setSubscriptions(res.subscriptions || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err) {
      console.error('Failed to load subscriptions:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSubscriptions();
  }, [page, limit, statusFilter, planFilter, debouncedSearch, expiryFrom, expiryTo]);

  const handleOpenHistory = async (sub: SaaSSubscription) => {
    setLoadingHistory(true);
    try {
      const res = await adminApi.getSubscriptionDetail(sub.id);
      setSelectedHistorySub(res.subscription);
    } catch {
      setSelectedHistorySub(sub);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleReasonAction = async () => {
    if (!reasonDialog || reason.trim().length < 3) return;
    setBusy(true);
    setNotice(null);
    try {
      const { sub, action } = reasonDialog;
      if (action === 'cancel') {
        await adminApi.cancelSubscription(sub.id, reason.trim(), (sub as any).updatedAt);
        setNotice(`Cancelled subscription for ${sub.customerEmail}.`);
      } else {
        await adminApi.updateSubscriptionStatus(
          sub.id,
          action,
          reason.trim(),
          (sub as any).updatedAt
        );
        setNotice(`${action === 'suspend' ? 'Suspended' : 'Reactivated'} subscription for ${sub.customerEmail}.`);
      }
      setReasonDialog(null);
      setReason('');
      await loadSubscriptions();
    } catch (err: any) {
      setNotice(err.message || 'Operation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <CreditCard size={22} className="text-orange-500" />
            <span>Subscription &amp; Lifecycle Management</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Search subscriptions, filter by plan or expiry window, extend UTC dates, or review full audit timelines.
          </p>
        </div>

        <button
          onClick={loadSubscriptions}
          className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin text-orange-500' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs">
          {notice}
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
        <div className="relative lg:col-span-2">
          <Search size={15} className="absolute left-3.5 top-2.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by customer email, shop name or plan..."
            className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
          />
        </div>

        <select
          value={planFilter}
          onChange={(e) => {
            setPlanFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
        >
          <option value="">All Plans</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <input
          type="date"
          title="Expiry From"
          value={expiryFrom}
          onChange={(e) => {
            setExpiryFrom(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
        />

        <input
          type="date"
          title="Expiry To"
          value={expiryTo}
          onChange={(e) => {
            setExpiryTo(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
        />
      </div>

      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-1.5 text-xs">
        {[
          { label: 'All', val: '' },
          { label: 'Active', val: 'active' },
          { label: 'Trialing', val: 'trialing' },
          { label: 'Past Due', val: 'past_due' },
          { label: 'Expired', val: 'expired' },
          { label: 'Cancelled', val: 'cancelled' },
          { label: 'Suspended', val: 'suspended' },
        ].map((item) => (
          <button
            key={item.label}
            onClick={() => {
              setStatusFilter(item.val);
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-xl font-bold border transition ${
              statusFilter === item.val
                ? 'bg-orange-600 text-white border-orange-600'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Subscriptions Table */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            <RefreshCw size={20} className="animate-spin text-orange-500 mx-auto mb-2" />
            Loading subscriptions...
          </div>
        ) : subscriptions.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">No subscriptions found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 uppercase font-bold text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Customer &amp; Shop</th>
                  <th className="py-3 px-4">Plan Snapshot</th>
                  <th className="py-3 px-4">Period End (UTC)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {subscriptions.map((sub: any) => (
                  <tr key={sub.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{sub.customerName}</div>
                      <div className="text-[11px] text-slate-400">
                        {sub.customerEmail} {sub.shopName ? `• ${sub.shopName}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-bold text-slate-800 dark:text-slate-200">{sub.planName}</span>
                      <span className="ml-1.5 text-[10px] text-slate-400 uppercase">
                        ({sub.billingInterval} • ₹{sub.amount ?? 0})
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-medium">
                      {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                          sub.status === 'active'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : sub.status === 'trialing'
                            ? 'bg-amber-500/10 text-amber-500'
                            : 'bg-red-500/10 text-red-500'
                        }`}
                      >
                        {sub.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => onExtendSubModal(sub)}
                          className="px-2.5 py-1 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1"
                        >
                          <CalendarPlus size={12} /> Extend
                        </button>
                        <button
                          onClick={() => handleOpenHistory(sub)}
                          className="p-1.5 text-slate-500 hover:text-orange-500 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                          title="View History"
                        >
                          <History size={14} />
                        </button>
                        <button
                          onClick={() => {
                            setReason('');
                            setReasonDialog({
                              sub,
                              action: sub.status === 'suspended' ? 'reactivate' : 'suspend',
                            });
                          }}
                          className="px-2 py-1 bg-slate-200 dark:bg-slate-700 rounded-lg text-[10px] font-bold"
                        >
                          {sub.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                        </button>
                        {sub.status !== 'cancelled' && (
                          <button
                            onClick={() => {
                              setReason('');
                              setReasonDialog({ sub, action: 'cancel' });
                            }}
                            className="px-2 py-1 bg-red-500/10 text-red-500 rounded-lg text-[10px] font-bold"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          page={pagination.page}
          limit={limit}
          total={pagination.total}
          totalPages={pagination.totalPages}
          onPageChange={setPage}
          onLimitChange={(next) => {
            setLimit(next);
            setPage(1);
          }}
        />
      </div>

      {/* Reason Dialog for Suspend / Reactivate / Cancel */}
      {reasonDialog && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <h3 className="font-bold text-sm capitalize">
              {reasonDialog.action} Subscription — {reasonDialog.sub.customerEmail}
            </h3>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Enter mandatory audit reason (min 3 chars)..."
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
              autoFocus
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setReasonDialog(null)}
                className="py-2 bg-slate-100 dark:bg-slate-700 rounded-xl text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleReasonAction}
                disabled={busy || reason.trim().length < 3}
                className="py-2 bg-orange-600 text-white rounded-xl text-xs font-bold disabled:opacity-50"
              >
                {busy ? 'Applying...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {selectedHistorySub && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-sm">Subscription Audit History</h3>
              <button onClick={() => setSelectedHistorySub(null)} className="text-slate-400">
                <X size={18} />
              </button>
            </div>
            {loadingHistory ? (
              <div className="py-6 text-center text-xs text-slate-400">Loading...</div>
            ) : (
              <div className="space-y-2 text-xs">
                {(selectedHistorySub.history || [])
                  .slice()
                  .reverse()
                  .map((h: any, i: number) => (
                    <div key={i} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40">
                      <div className="flex justify-between font-bold">
                        <span>{h.action}</span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(h.timestamp).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Actor: {h.actor} {h.note ? `• ${h.note}` : ''}
                      </p>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
