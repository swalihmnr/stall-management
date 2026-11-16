import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import {
  Users,
  CreditCard,
  DollarSign,
  TrendingUp,
  Clock,
  AlertTriangle,
  RefreshCw,
  PlusCircle,
  ArrowUpRight,
} from 'lucide-react';
import { SaaSSubscription } from '../../../shared/src/types';

interface Props {
  onNavigate: (module: string) => void;
  onExtendSubModal: (sub: SaaSSubscription) => void;
}

export function OverviewModule({ onNavigate, onExtendSubModal }: Props) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getDashboard();
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load dashboard metrics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-400 gap-3">
        <RefreshCw size={24} className="animate-spin text-orange-500" />
        <p className="text-xs font-semibold">Loading real-time SaaS statistics...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-red-500/10 border border-red-500/30 p-6 rounded-2xl text-center space-y-3">
        <AlertTriangle size={32} className="text-red-500 mx-auto" />
        <p className="text-sm font-bold text-red-400">{error || 'Could not load data'}</p>
        <button
          onClick={loadData}
          className="px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-bold"
        >
          Retry
        </button>
      </div>
    );
  }

  const { metrics, upcomingExpirations, recentCustomers, recentPayments } = data;

  const totalSubsCount = metrics.activeSubs + metrics.trialSubs + metrics.pastDueSubs + metrics.expiredSubs + metrics.cancelledSubs || 1;
  const activePct = Math.round((metrics.activeSubs / totalSubsCount) * 100);
  const trialPct = Math.round((metrics.trialSubs / totalSubsCount) * 100);
  const expiredPct = Math.round((metrics.expiredSubs / totalSubsCount) * 100);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <span>SaaS Overview & Revenue Dashboard</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time subscriber health, recurring revenue, and subscription operations
          </p>
        </div>

        {/* Action Shortcuts */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigate('payments')}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
          >
            <PlusCircle size={14} />
            <span>Record Payment</span>
          </button>
          <button
            onClick={() => onNavigate('plans')}
            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border border-slate-700"
          >
            <span>Manage Plans</span>
          </button>
        </div>
      </div>

      {/* 1. Core KPIs Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* MRR */}
        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-[11px] font-bold uppercase tracking-wider">Monthly Recurring (MRR)</span>
            <div className="p-2 bg-orange-500/10 text-orange-500 rounded-xl">
              <DollarSign size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100">
            ₹{metrics.mrr.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
            <TrendingUp size={12} />
            <span>ARR: ₹{metrics.arr.toLocaleString('en-IN')}</span>
          </p>
        </div>

        {/* Total Customers */}
        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total Customers</span>
            <div className="p-2 bg-blue-500/10 text-blue-500 rounded-xl">
              <Users size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100">
            {metrics.totalCustomers}
          </p>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
            <span className="text-emerald-500 font-bold">{metrics.activeSubs} Active</span>
            <span>•</span>
            <span className="text-amber-500 font-bold">{metrics.trialSubs} Trialing</span>
          </div>
        </div>

        {/* Total Collected Revenue */}
        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total Revenue</span>
            <div className="p-2 bg-emerald-500/10 text-emerald-500 rounded-xl">
              <CreditCard size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            ₹{metrics.totalRevenue.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
            Paid conversions: <strong>{metrics.conversionRate}</strong>
          </p>
        </div>

        {/* Failed / At-Risk Subscriptions */}
        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-[11px] font-bold uppercase tracking-wider">At-Risk Subscriptions</span>
            <div className="p-2 bg-red-500/10 text-red-500 rounded-xl">
              <AlertTriangle size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-red-600 dark:text-red-400">
            {metrics.pastDueSubs + metrics.expiredSubs}
          </p>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="text-red-400 font-bold">{metrics.expiredSubs} Expired</span>
            <span>•</span>
            <span className="text-amber-400 font-bold">{metrics.pastDueSubs} Past Due</span>
          </div>
        </div>
      </div>

      {/* 2. Subscription Breakdown Bar */}
      <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Subscription Lifecycle Distribution
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {metrics.activeSubs + metrics.trialSubs} current active accounts
          </span>
        </div>

        {/* Visual Progress Stack */}
        <div className="h-3 w-full bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden flex">
          <div style={{ width: `${activePct}%` }} className="bg-emerald-500 transition-all" title={`Active: ${activePct}%`} />
          <div style={{ width: `${trialPct}%` }} className="bg-amber-500 transition-all" title={`Trial: ${trialPct}%`} />
          <div style={{ width: `${expiredPct}%` }} className="bg-red-500 transition-all" title={`Expired: ${expiredPct}%`} />
        </div>

        {/* Legend */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span className="text-slate-600 dark:text-slate-300">Active Paid: <strong>{metrics.activeSubs}</strong></span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            <span className="text-slate-600 dark:text-slate-300">14-Day Trial: <strong>{metrics.trialSubs}</strong></span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-red-500" />
            <span className="text-slate-600 dark:text-slate-300">Expired: <strong>{metrics.expiredSubs}</strong></span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-slate-400" />
            <span className="text-slate-600 dark:text-slate-300">Cancelled: <strong>{metrics.cancelledSubs}</strong></span>
          </div>
        </div>
      </div>

      {/* 3. Upcoming Expirations Alert */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-amber-500">
            <Clock size={16} />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Upcoming Expirations (Next 7 Days)
            </h2>
          </div>
          <span className="text-[11px] bg-amber-500/10 text-amber-500 px-2.5 py-0.5 rounded-full font-bold border border-amber-500/20">
            {upcomingExpirations.length} expiring soon
          </span>
        </div>

        {upcomingExpirations.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">
            ✓ No customer subscriptions expiring within the next 7 days.
          </p>
        ) : (
          <div className="space-y-2">
            {upcomingExpirations.map((sub: SaaSSubscription) => (
              <div
                key={sub.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 text-xs gap-2"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {sub.customerName}
                    </span>
                    <span className="text-[10px] bg-slate-200 dark:bg-slate-700 px-2 py-0.5 rounded text-slate-600 dark:text-slate-300 font-semibold">
                      {sub.planName}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {sub.customerEmail} • Expires: {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                  </p>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-auto">
                  <button
                    onClick={() => onExtendSubModal(sub)}
                    className="px-3 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 active:scale-95 shadow-sm"
                  >
                    <span>+ Extend Days</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Two Column Grid: Recent Registrations & Recent Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent Customer Registrations */}
        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Users size={16} className="text-blue-500" />
              <span>Recent Registrations</span>
            </h2>
            <button
              onClick={() => onNavigate('customers')}
              className="text-xs text-orange-500 hover:underline flex items-center gap-0.5 font-bold"
            >
              <span>View All</span>
              <ArrowUpRight size={13} />
            </button>
          </div>

          <div className="space-y-2">
            {recentCustomers.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">No registered customers yet.</p>
            ) : (
              recentCustomers.map((c: any) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100">{c.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{c.email} • {c.businessName || 'Chicken Stall'}</p>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                    c.status === 'active'
                      ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                      : 'bg-red-500/10 text-red-500 border border-red-500/20'
                  }`}>
                    {c.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Payment Activity */}
        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <CreditCard size={16} className="text-emerald-500" />
              <span>Recent Payments</span>
            </h2>
            <button
              onClick={() => onNavigate('payments')}
              className="text-xs text-orange-500 hover:underline flex items-center gap-0.5 font-bold"
            >
              <span>View All</span>
              <ArrowUpRight size={13} />
            </button>
          </div>

          <div className="space-y-2">
            {recentPayments.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">No payment transactions yet.</p>
            ) : (
              recentPayments.map((p: any) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">₹{p.amount}</span>
                      <span className="text-[10px] bg-slate-200 dark:bg-slate-700 px-1.5 py-0.5 rounded text-slate-700 dark:text-slate-300 font-semibold uppercase">
                        {p.paymentMethod}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {p.customerName} • {new Date(p.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">
                    {p.receiptNumber}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

