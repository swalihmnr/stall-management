import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import { SaaSSubscription } from '../../../shared/src/types';
import {
  Users,
  CheckCircle2,
  MailWarning,
  CreditCard,
  Clock,
  ArrowUpRight,
  RefreshCw,
  ShieldOff,
  TrendingUp,
  BarChart3,
  Activity,
} from 'lucide-react';

interface Props {
  onNavigate: (tab: string) => void;
  onExtendSubModal: (sub: SaaSSubscription) => void;
}

type ActivityTab =
  | 'registrations'
  | 'verifications'
  | 'purchases'
  | 'expirations'
  | 'failedPayments'
  | 'adminActions';

function MiniBarChart({
  title,
  subtitle,
  data,
  primaryKey,
  secondaryKey,
  primaryColor,
  secondaryColor,
  primaryLabel,
  secondaryLabel,
  formatVal,
}: {
  title: string;
  subtitle: string;
  data: Array<Record<string, any>>;
  primaryKey: string;
  secondaryKey?: string;
  primaryColor: string;
  secondaryColor?: string;
  primaryLabel: string;
  secondaryLabel?: string;
  formatVal?: (v: number) => string;
}) {
  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(Number(d[primaryKey] || 0), Number(secondaryKey ? d[secondaryKey] || 0 : 0)))
  );

  return (
    <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            {title}
          </h3>
          <p className="text-[11px] text-slate-400">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-semibold text-slate-500">
          <span className="flex items-center gap-1">
            <span className={`w-2 h-2 rounded-full ${primaryColor}`} />
            {primaryLabel}
          </span>
          {secondaryLabel && secondaryColor && (
            <span className="flex items-center gap-1">
              <span className={`w-2 h-2 rounded-full ${secondaryColor}`} />
              {secondaryLabel}
            </span>
          )}
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-32 flex items-center justify-center text-xs text-slate-400">
          No recorded activity in this period yet.
        </div>
      ) : (
        <div className="h-32 flex items-end gap-1 pt-2 border-b border-slate-200 dark:border-slate-700/60">
          {data.slice(-18).map((row, idx) => {
            const pVal = Number(row[primaryKey] || 0);
            const sVal = secondaryKey ? Number(row[secondaryKey] || 0) : 0;
            const pPct = Math.max(4, Math.round((pVal / maxVal) * 100));
            const sPct = secondaryKey ? Math.max(sVal > 0 ? 4 : 0, Math.round((sVal / maxVal) * 100)) : 0;
            const tip = `${row.date}: ${primaryLabel} ${formatVal ? formatVal(pVal) : pVal}${
              secondaryLabel ? ` | ${secondaryLabel} ${sVal}` : ''
            }`;

            return (
              <div
                key={row.date || idx}
                title={tip}
                className="flex-1 h-full flex items-end justify-center gap-0.5 group"
              >
                <div
                  style={{ height: `${pPct}%` }}
                  className={`w-full rounded-t ${primaryColor} opacity-85 group-hover:opacity-100 transition-all`}
                />
                {secondaryKey && secondaryColor && (
                  <div
                    style={{ height: `${sPct}%` }}
                    className={`w-full rounded-t ${secondaryColor} opacity-85 group-hover:opacity-100 transition-all`}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {data.length > 0 && (
        <div className="flex justify-between text-[10px] text-slate-400 font-mono">
          <span>{data[Math.max(0, data.length - 18)]?.date}</span>
          <span>{data[data.length - 1]?.date}</span>
        </div>
      )}
    </div>
  );
}

export function OverviewModule({ onNavigate, onExtendSubModal }: Props) {
  const [dateRange, setDateRange] = useState<'7d' | '30d' | '90d'>('30d');
  const [summary, setSummary] = useState<any>(null);
  const [regTrends, setRegTrends] = useState<any[]>([]);
  const [subTrends, setSubTrends] = useState<any>(null);
  const [activityTab, setActivityTab] = useState<ActivityTab>('registrations');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async (range = dateRange) => {
    setLoading(true);
    setError(null);
    try {
      const [sum, reg, sub] = await Promise.all([
        adminApi.getDashboardSummary(range),
        adminApi.getRegistrationTrends(range),
        adminApi.getSubscriptionTrends(range),
      ]);
      setSummary(sum);
      setRegTrends(reg.series || []);
      setSubTrends(sub);
    } catch (err: any) {
      setError(err.message || 'Failed to load aggregated dashboard metrics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll(dateRange);
  }, [dateRange]);

  if (loading && !summary) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white dark:bg-slate-800 animate-pulse border border-slate-200 dark:border-slate-700" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 rounded-2xl bg-white dark:bg-slate-800 animate-pulse border border-slate-200 dark:border-slate-700" />
          ))}
        </div>
      </div>
    );
  }

  const m = summary?.metrics || {};
  const planDist = summary?.planDistribution || [];
  const upcoming = summary?.upcomingExpirations || [];
  const recent = summary?.recentActivity || {};
  const subTotal = Math.max(
    1,
    (m.activeSubscriptions || 0) +
      (m.trialUsers || 0) +
      (m.expiredSubscriptions || 0) +
      (m.cancelledSubscriptions || 0) +
      (m.suspendedSubscriptions || 0)
  );
  const activePct = Math.round(((m.activeSubscriptions || 0) / subTotal) * 100);
  const trialPct = Math.round(((m.trialUsers || 0) / subTotal) * 100);
  const expiredPct = Math.round(((m.expiredSubscriptions || 0) / subTotal) * 100);

  return (
    <div className="space-y-5">
      {/* Header & Range Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100">
            SaaS Platform Overview
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time MongoDB aggregations across accounts, subscriptions, licensing &amp; MRR (customer shop data stays local).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 text-xs">
            {(['7d', '30d', '90d'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setDateRange(r)}
                className={`px-2.5 py-1 rounded-lg font-bold transition ${
                  dateRange === r
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {r.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            onClick={() => loadAll(dateRange)}
            className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-orange-500 transition"
            title="Refresh Aggregations"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-400">
          {error}
        </div>
      )}

      {/* 1. Primary KPI Cards (10 Spec Metrics) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase">
            <span>Total Users</span>
            <Users size={15} className="text-blue-500" />
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100">{m.totalUsers ?? 0}</p>
          <p className="text-[11px] text-slate-500">+{m.newRegistrations ?? 0} in last {dateRange}</p>
        </div>

        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase">
            <span>Verification</span>
            <CheckCircle2 size={15} className="text-emerald-500" />
          </div>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            {m.verifiedUsers ?? 0}
          </p>
          <p className="text-[11px] text-amber-500 flex items-center gap-1 font-semibold">
            <MailWarning size={12} /> {m.unverifiedUsers ?? 0} unverified
          </p>
        </div>

        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase">
            <span>Subscriptions</span>
            <TrendingUp size={15} className="text-orange-500" />
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100">
            {m.activeSubscriptions ?? 0} <span className="text-xs font-semibold text-slate-400">Active</span>
          </p>
          <p className="text-[11px] text-slate-500">
            {m.trialUsers ?? 0} Trial &bull; {m.expiredSubscriptions ?? 0} Expired &bull; {m.cancelledSubscriptions ?? 0} Cancelled
          </p>
        </div>

        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase">
            <span>MRR (Est.)</span>
            <CreditCard size={15} className="text-emerald-500" />
          </div>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            ₹{(m.mrr ?? 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500">
            Collected: ₹{(m.totalRevenue ?? 0).toLocaleString('en-IN')} ({m.conversionRate || '0%'})
          </p>
        </div>

        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-1 col-span-2 md:col-span-1">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase">
            <span>Suspended / Risk</span>
            <ShieldOff size={15} className="text-red-500" />
          </div>
          <p className="text-2xl font-black text-red-600 dark:text-red-400">
            {m.suspendedAccounts ?? 0}
          </p>
          <p className="text-[11px] text-slate-500">
            {m.pendingPayments ?? 0} payment approval(s) waiting
          </p>
        </div>
      </div>

      {/* 2. Five Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Chart 1: Registration Trends */}
        <MiniBarChart
          title="1. User Registration Trends"
          subtitle={`Daily signups vs email verified (${dateRange})`}
          data={regTrends}
          primaryKey="registrations"
          secondaryKey="verified"
          primaryColor="bg-blue-500"
          secondaryColor="bg-emerald-500"
          primaryLabel="Registered"
          secondaryLabel="Verified"
        />

        {/* Chart 2: Subscription Growth */}
        <MiniBarChart
          title="2. Subscription Growth"
          subtitle={`Total vs Paid plan subscriptions (${dateRange})`}
          data={subTrends?.subscriptionGrowth || []}
          primaryKey="total"
          secondaryKey="paid"
          primaryColor="bg-orange-500"
          secondaryColor="bg-emerald-500"
          primaryLabel="Total"
          secondaryLabel="Paid"
        />

        {/* Chart 3: Payment Trends */}
        <MiniBarChart
          title="3. Payment Trends"
          subtitle={`Daily collected revenue (₹) vs failed count (${dateRange})`}
          data={subTrends?.paymentTrends || []}
          primaryKey="successfulAmount"
          secondaryKey="failedCount"
          primaryColor="bg-emerald-500"
          secondaryColor="bg-red-500"
          primaryLabel="Revenue"
          secondaryLabel="Failed"
          formatVal={(v) => `₹${v}`}
        />

        {/* Charts 4 & 5: Active vs Expired + Plan Distribution */}
        <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <BarChart3 size={14} className="text-orange-500" />
                <span>4. Active vs Expired Subscriptions</span>
              </h3>
              <span className="text-[11px] text-slate-400">{subTotal} total tracked</span>
            </div>
            <div className="h-3 w-full bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden flex">
              <div style={{ width: `${activePct}%` }} className="bg-emerald-500" title={`Active: ${activePct}%`} />
              <div style={{ width: `${trialPct}%` }} className="bg-amber-500" title={`Trial: ${trialPct}%`} />
              <div style={{ width: `${expiredPct}%` }} className="bg-red-500" title={`Expired: ${expiredPct}%`} />
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-300">
              <span>Active: <strong>{m.activeSubscriptions ?? 0}</strong></span>
              <span>Trial: <strong>{m.trialUsers ?? 0}</strong></span>
              <span>Expired: <strong>{m.expiredSubscriptions ?? 0}</strong></span>
              <span>Cancelled: <strong>{m.cancelledSubscriptions ?? 0}</strong></span>
              <span>Suspended: <strong>{m.suspendedSubscriptions ?? 0}</strong></span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              5. Plan Distribution
            </h3>
            {planDist.length === 0 ? (
              <p className="text-xs text-slate-400">No subscriptions mapped yet.</p>
            ) : (
              <div className="space-y-1.5">
                {planDist.map((p: any) => {
                  const pct = Math.min(100, Math.round((p.totalCount / subTotal) * 100));
                  return (
                    <div key={p.planSlug} className="space-y-0.5 text-[11px]">
                      <div className="flex justify-between">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">{p.planName}</span>
                        <span className="text-slate-500">{p.activeCount} active / {p.totalCount} total</span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                        <div style={{ width: `${pct}%` }} className="h-full bg-orange-500 rounded-full" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Upcoming Expirations (Next 7 Days) */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-amber-500">
            <Clock size={16} />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Upcoming Expirations (Next 7 Days)
            </h2>
          </div>
          <span className="text-[11px] bg-amber-500/10 text-amber-500 px-2.5 py-0.5 rounded-full font-bold border border-amber-500/20">
            {upcoming.length} expiring soon
          </span>
        </div>

        {upcoming.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-3">
            No paid subscriptions expiring in the next 7 days.
          </p>
        ) : (
          <div className="space-y-2">
            {upcoming.map((sub: any) => (
              <div
                key={sub.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 text-xs gap-2"
              >
                <div>
                  <span className="font-bold text-slate-900 dark:text-slate-100">{sub.customerName}</span>
                  <span className="ml-2 text-[10px] bg-slate-200 dark:bg-slate-700 px-2 py-0.5 rounded font-semibold">
                    {sub.planName}
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {sub.customerEmail} &bull; Expires: {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                  </p>
                </div>
                <button
                  onClick={() => onExtendSubModal(sub)}
                  className="px-3 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-xs font-bold self-end sm:self-auto"
                >
                  + Extend Days
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Multi-Stream Recent Activity */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700/60 pb-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Activity size={16} className="text-orange-500" />
            <span>Recent SaaS Activity</span>
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'registrations', label: 'Users' },
              { id: 'verifications', label: 'Verified' },
              { id: 'purchases', label: 'Purchases' },
              { id: 'expirations', label: 'Expired' },
              { id: 'failedPayments', label: 'Failed Payments' },
              { id: 'adminActions', label: 'Admin Actions' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setActivityTab(t.id as ActivityTab)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  activityTab === t.id
                    ? 'bg-orange-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 text-xs">
          {(recent[activityTab] || []).length === 0 ? (
            <p className="text-center text-slate-400 py-5">No recent records in this category.</p>
          ) : (
            (recent[activityTab] || []).map((item: any, idx: number) => (
              <div
                key={item.id || idx}
                className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40"
              >
                <div>
                  <p className="font-bold text-slate-900 dark:text-slate-100">
                    {item.action || item.planName || item.name || item.customerEmail || item.email}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {item.actorEmail
                      ? `${item.actorEmail} (${item.actorRole}) → ${item.targetLabel || item.targetType}`
                      : item.receiptNumber
                      ? `${item.customerEmail} • ₹${item.amount} • ${item.receiptNumber}`
                      : item.rejectionReason
                      ? `${item.customerEmail} • ${item.rejectionReason}`
                      : item.email || item.customerEmail}
                  </p>
                </div>
                <span className="text-[10px] text-slate-400 whitespace-nowrap ml-2">
                  {new Date(
                    item.verifiedAt || item.currentPeriodEnd || item.createdAt
                  ).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>

        <div className="flex justify-end gap-4 pt-1 text-xs">
          <button
            onClick={() => onNavigate('users')}
            className="text-orange-500 hover:underline font-bold inline-flex items-center gap-0.5"
          >
            Manage Users <ArrowUpRight size={13} />
          </button>
          <button
            onClick={() => onNavigate('payments')}
            className="text-orange-500 hover:underline font-bold inline-flex items-center gap-0.5"
          >
            View Payments <ArrowUpRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
