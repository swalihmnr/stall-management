import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import { AppDialog } from '../../components/AppDialog';
import {
  Users,
  Search,
  Eye,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  ArrowLeft,
  CalendarPlus,
  Smartphone,
  FileEdit,
  Send,
  CheckCircle2,
  Trash2,
  KeyRound,
  CreditCard,
  History,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import { SaaSSubscription, SaaSPlan } from '../../../shared/src/types';

interface Props {
  plans: SaaSPlan[];
  onExtendSubModal: (sub: SaaSSubscription) => void;
  onRefreshDashboard: () => void;
}

export function CustomersModule({ plans, onExtendSubModal, onRefreshDashboard }: Props) {
  // Persisted table query state (preserved automatically while inspecting user detail!)
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [verificationFilter, setVerificationFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [subStatusFilter, setSubStatusFilter] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [registeredFrom, setRegisteredFrom] = useState('');
  const [registeredTo, setRegisteredTo] = useState('');
  const [expiryFrom, setExpiryFrom] = useState('');
  const [expiryTo, setExpiryTo] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 25 | 50 | 100>(25);
  const [users, setUsers] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // User Detail Page View (when selectedUserId !== null, hides table without losing filters/page state!)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<any>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [adminNotes, setAdminNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

  // Modals inside detail view
  const [actionReasonModal, setActionReasonModal] = useState<{
    mode: 'verify' | 'suspend' | 'reactivate' | 'delete' | 'cancel_sub' | 'revoke_license';
    targetId: string;
    title: string;
    description: string;
    expectedUpdatedAt?: string;
  } | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  const [changePlanSub, setChangePlanSub] = useState<any>(null);
  const [targetPlanId, setTargetPlanId] = useState('');
  const [targetInterval, setTargetInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [savingPlanChange, setSavingPlanChange] = useState(false);

  const [dialog, setDialog] = useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm?: () => void;
  }>({ visible: false, title: '', message: '' });

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getUsers({
        page,
        limit,
        search: debouncedSearch,
        verificationStatus: verificationFilter,
        accountStatus: accountFilter,
        subscriptionStatus: subStatusFilter,
        planId: planFilter,
        registeredFrom,
        registeredTo,
        expiryFrom,
        expiryTo,
      });
      setUsers(res.users || []);
      setPagination(res.pagination || { page: 1, limit, total: 0, totalPages: 1 });
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Failed to load users' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [
    page,
    limit,
    debouncedSearch,
    verificationFilter,
    accountFilter,
    subStatusFilter,
    planFilter,
    registeredFrom,
    registeredTo,
    expiryFrom,
    expiryTo,
  ]);

  const loadUserDetail = async (userId: string) => {
    setSelectedUserId(userId);
    setLoadingDetail(true);
    setNotice(null);
    try {
      const data = await adminApi.getUserDetail(userId);
      setDetailData(data);
      setAdminNotes(data.user?.adminNotes || '');
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Failed to load user profile' });
      setSelectedUserId(null);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleActionWithReasonSubmit = async () => {
    if (!actionReasonModal || reasonText.trim().length < 5) {
      setNotice({ type: 'err', text: 'Please provide an audit reason of at least 5 characters.' });
      return;
    }
    setSubmittingAction(true);
    setNotice(null);
    try {
      const { mode, targetId, expectedUpdatedAt } = actionReasonModal;
      if (mode === 'verify') {
        await adminApi.verifyUserManual(targetId, reasonText.trim());
        setNotice({ type: 'ok', text: 'User email verified manually and audited.' });
      } else if (mode === 'suspend') {
        await adminApi.updateUserStatus(targetId, 'suspended', reasonText.trim());
        setNotice({ type: 'ok', text: 'Account suspended and active sessions revoked.' });
      } else if (mode === 'reactivate') {
        await adminApi.updateUserStatus(targetId, 'active', reasonText.trim());
        setNotice({ type: 'ok', text: 'Account reactivated.' });
      } else if (mode === 'delete') {
        await adminApi.updateUserStatus(targetId, 'deleted', reasonText.trim());
        setNotice({ type: 'ok', text: 'Account marked deleted and sessions revoked.' });
      } else if (mode === 'cancel_sub') {
        await adminApi.cancelSubscription(targetId, reasonText.trim(), expectedUpdatedAt);
        setNotice({ type: 'ok', text: 'Subscription cancelled.' });
      } else if (mode === 'revoke_license') {
        await adminApi.revokeLicense(targetId, reasonText.trim());
        setNotice({ type: 'ok', text: 'License revoked.' });
      }

      setActionReasonModal(null);
      setReasonText('');
      if (selectedUserId) await loadUserDetail(selectedUserId);
      await loadUsers();
      onRefreshDashboard();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Operation failed' });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleResendVerification = (user: any) => {
    setDialog({
      visible: true,
      title: 'Resend Email Verification OTP',
      message: `Send a new 6-digit OTP verification challenge to ${user.email}?`,
      onConfirm: async () => {
        setDialog((d) => ({ ...d, visible: false }));
        try {
          const res = await adminApi.resendUserVerification(user.id);
          setNotice({
            type: 'ok',
            text: res.emailSent
              ? `Verification email sent to ${user.email}.`
              : `Verification OTP generated for ${user.email} (SMTP not configured on server).`,
          });
          if (selectedUserId) await loadUserDetail(selectedUserId);
        } catch (err: any) {
          setNotice({ type: 'err', text: err.message || 'Could not resend verification' });
        }
      },
    });
  };

  const handleSaveNotes = async () => {
    if (!selectedUserId) return;
    setSavingNotes(true);
    try {
      await adminApi.saveCustomerNotes(selectedUserId, adminNotes);
      setNotice({ type: 'ok', text: 'Admin notes updated.' });
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Failed to save notes' });
    } finally {
      setSavingNotes(false);
    }
  };

  const handleChangePlanSubmit = async () => {
    if (!changePlanSub || !targetPlanId) return;
    setSavingPlanChange(true);
    try {
      await adminApi.changeSubscriptionPlan(
        changePlanSub.id,
        targetPlanId,
        targetInterval,
        'Admin plan change from User Detail view',
        changePlanSub.updatedAt
      );
      setChangePlanSub(null);
      setNotice({ type: 'ok', text: 'Subscription plan updated and license re-signed.' });
      if (selectedUserId) await loadUserDetail(selectedUserId);
      await loadUsers();
      onRefreshDashboard();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Failed to update plan' });
    } finally {
      setSavingPlanChange(false);
    }
  };

  // ══════════════════ USER DETAIL VIEW ══════════════════════════════════════
  if (selectedUserId) {
    const u = detailData?.user;
    const primarySub = detailData?.primarySubscription;
    const subs = detailData?.subscriptions || [];
    const licenses = detailData?.licenses || [];
    const devices = detailData?.devices || [];
    const payments = detailData?.payments || [];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => setSelectedUserId(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold hover:border-orange-500 transition"
          >
            <ArrowLeft size={14} />
            <span>Back to Users (Page {page})</span>
          </button>

          {u && (
            <div className="flex flex-wrap items-center gap-2">
              {u.verificationStatus !== 'verified' && (
                <>
                  <button
                    onClick={() => handleResendVerification(u)}
                    className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Send size={13} /> Resend OTP
                  </button>
                  <button
                    onClick={() => {
                      setReasonText('');
                      setActionReasonModal({
                        mode: 'verify',
                        targetId: u.id,
                        title: `Manually Verify ${u.email}`,
                        description: 'Creates a permanent audit record verifying this customer email.',
                      });
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 size={13} /> Verify Manually
                  </button>
                </>
              )}
              {u.accountStatus === 'active' ? (
                <button
                  onClick={() => {
                    setReasonText('');
                    setActionReasonModal({
                      mode: 'suspend',
                      targetId: u.id,
                      title: `Suspend ${u.email}`,
                      description: 'Blocks portal login and revokes active refresh sessions.',
                    });
                  }}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <ShieldAlert size={13} /> Suspend Account
                </button>
              ) : (
                <button
                  onClick={() => {
                    setReasonText('');
                    setActionReasonModal({
                      mode: 'reactivate',
                      targetId: u.id,
                      title: `Reactivate ${u.email}`,
                      description: 'Restores account access.',
                    });
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <ShieldCheck size={13} /> Reactivate
                </button>
              )}
              {u.accountStatus !== 'deleted' && (
                <button
                  onClick={() => {
                    setReasonText('');
                    setActionReasonModal({
                      mode: 'delete',
                      targetId: u.id,
                      title: `Soft-Delete ${u.email}`,
                      description: 'Marks account deleted and revokes all active tokens.',
                    });
                  }}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-red-900 text-red-400 border border-red-500/30 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Trash2 size={13} /> Soft Delete
                </button>
              )}
            </div>
          )}
        </div>

        {notice && (
          <div
            className={`p-3 rounded-xl text-xs border ${
              notice.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-red-500/10 border-red-500/30 text-red-400'
            }`}
          >
            {notice.text}
          </div>
        )}

        {loadingDetail || !u ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            <RefreshCw size={20} className="animate-spin text-orange-500 mx-auto mb-2" />
            Loading full account, subscription, device &amp; payment history...
          </div>
        ) : (
          <div className="space-y-4">
            {/* Account Information */}
            <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 pb-3">
                <div>
                  <h2 className="text-lg font-black text-slate-900 dark:text-slate-100">{u.name}</h2>
                  <p className="text-xs text-slate-400">
                    {u.email} &bull; ID: <code className="text-orange-500 font-mono">{u.id}</code>
                  </p>
                </div>
                <div className="flex gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                      u.verificationStatus === 'verified'
                        ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                        : 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                    }`}
                  >
                    Email {u.verificationStatus}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                      u.accountStatus === 'active'
                        ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                        : 'bg-red-500/10 text-red-500 border border-red-500/20'
                    }`}
                  >
                    {u.accountStatus}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-[10px] uppercase text-slate-400 font-bold block">Created At</span>
                  <span className="font-semibold">{new Date(u.createdAt).toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400 font-bold block">Last Login</span>
                  <span className="font-semibold">
                    {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400 font-bold block">Verified At</span>
                  <span className="font-semibold">
                    {u.verifiedAt ? new Date(u.verifiedAt).toLocaleString() : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400 font-bold block">Shops Owned</span>
                  <span className="font-semibold">{detailData.shops?.length || 0}</span>
                </div>
              </div>
            </div>

            {/* Subscription Info & Actions */}
            <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <History size={16} className="text-orange-500" />
                  <span>Subscription &amp; Lifecycle History</span>
                </h3>
                {primarySub && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => onExtendSubModal({ ...primarySub, customerName: u.name, customerEmail: u.email })}
                      className="px-3 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1"
                    >
                      <CalendarPlus size={13} /> Extend Days
                    </button>
                    <button
                      onClick={() => {
                        setChangePlanSub(primarySub);
                        setTargetPlanId(primarySub.planId);
                      }}
                      className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold"
                    >
                      Change Plan
                    </button>
                    {primarySub.status !== 'cancelled' && (
                      <button
                        onClick={() => {
                          setReasonText('');
                          setActionReasonModal({
                            mode: 'cancel_sub',
                            targetId: primarySub.id,
                            expectedUpdatedAt: primarySub.updatedAt,
                            title: 'Cancel Subscription',
                            description: 'Cancels the active subscription cleanly without deleting customer local data.',
                          });
                        }}
                        className="px-3 py-1.5 bg-red-600/90 hover:bg-red-600 text-white rounded-xl text-xs font-bold"
                      >
                        Cancel Subscription
                      </button>
                    )}
                  </div>
                )}
              </div>

              {subs.length === 0 ? (
                <p className="text-xs text-slate-400">No shop subscription created for this user yet.</p>
              ) : (
                subs.map((sub: any) => (
                  <div
                    key={sub.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-black text-orange-500 text-sm">{sub.planName}</span>
                        <span className="ml-2 uppercase text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700">
                          {sub.billingInterval}
                        </span>
                      </div>
                      <span className="uppercase text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-500">
                        {sub.status}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-500">
                      <span>Start: {new Date(sub.startDate).toLocaleDateString()}</span>
                      <span>Expiry: {new Date(sub.currentPeriodEnd).toLocaleDateString()}</span>
                      <span>Auto-Renew: {sub.autoRenew ? 'On' : 'Off'}</span>
                      <span>Latest Pay Ref: {sub.latestPaymentId ? String(sub.latestPaymentId).slice(-8) : '—'}</span>
                    </div>
                    {sub.history?.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-700/50 space-y-1 max-h-40 overflow-y-auto">
                        {sub.history
                          .slice()
                          .reverse()
                          .map((h: any, idx: number) => (
                            <div key={idx} className="text-[11px] flex justify-between text-slate-500">
                              <span>
                                <strong className="text-slate-700 dark:text-slate-300">{h.action}</strong>
                                {h.note ? ` — ${h.note}` : ''}
                              </span>
                              <span className="ml-2 shrink-0">
                                {new Date(h.timestamp).toLocaleDateString()}
                              </span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Devices & Licenses */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 space-y-3 text-xs">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <KeyRound size={15} className="text-orange-500" />
                  <span>Licenses ({licenses.length})</span>
                </h3>
                {licenses.length === 0 ? (
                  <p className="text-slate-400">No licenses issued.</p>
                ) : (
                  licenses.map((l: any) => (
                    <div
                      key={l.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-mono font-bold text-slate-800 dark:text-slate-200">{l.licenseKey}</p>
                        <p className="text-[11px] text-slate-500">
                          Status: <strong>{l.status}</strong> &bull; Max Devices: {l.maxDevices} &bull; Valid until{' '}
                          {new Date(l.expiresAt).toLocaleDateString()}
                        </p>
                      </div>
                      {l.status !== 'revoked' && (
                        <button
                          onClick={() => {
                            setReasonText('');
                            setActionReasonModal({
                              mode: 'revoke_license',
                              targetId: l.id,
                              title: `Revoke License ${l.licenseKey}`,
                              description: 'Revokes signed license immediately on online validation.',
                            });
                          }}
                          className="px-2.5 py-1 bg-red-600 text-white rounded-lg text-[10px] font-bold shrink-0"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 space-y-3 text-xs">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Smartphone size={15} className="text-blue-500" />
                  <span>Registered Devices ({devices.length})</span>
                </h3>
                {devices.length === 0 ? (
                  <p className="text-slate-400">No devices activated yet.</p>
                ) : (
                  devices.map((d: any) => (
                    <div
                      key={d.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-bold">
                          {d.deviceName} ({d.platform})
                        </p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {d.deviceIdentifier} &bull; Last seen:{' '}
                          {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleDateString() : '—'}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          d.status === 'active'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : 'bg-red-500/10 text-red-500'
                        }`}
                      >
                        {d.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Payments History & Notes */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 space-y-3 text-xs">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <CreditCard size={15} className="text-emerald-500" />
                  <span>Payment History ({payments.length})</span>
                </h3>
                {payments.length === 0 ? (
                  <p className="text-slate-400">No payments recorded.</p>
                ) : (
                  payments.map((p: any) => (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/40 flex justify-between items-center"
                    >
                      <div>
                        <span className="font-bold">₹{p.amount}</span> — {p.planName} ({p.method})
                        <p className="text-[10px] font-mono text-slate-400">{p.receiptNumber}</p>
                      </div>
                      <span className="uppercase font-bold text-[10px] px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700">
                        {p.status}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 space-y-2 text-xs">
                <label className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <FileEdit size={14} className="text-orange-500" />
                  <span>Internal Support Notes</span>
                </label>
                <textarea
                  rows={4}
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                  placeholder="Add customer notes..."
                />
                <div className="flex justify-end">
                  <button
                    onClick={handleSaveNotes}
                    disabled={savingNotes}
                    className="px-3.5 py-1.5 bg-orange-600 text-white rounded-xl font-bold"
                  >
                    {savingNotes ? 'Saving...' : 'Save Notes'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Reason Confirmation Modal */}
        {actionReasonModal && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                {actionReasonModal.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {actionReasonModal.description}
              </p>
              <textarea
                rows={3}
                value={reasonText}
                onChange={(e) => setReasonText(e.target.value)}
                placeholder="Enter mandatory audit reason (minimum 5 characters)..."
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                autoFocus
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setActionReasonModal(null)}
                  className="py-2 bg-slate-100 dark:bg-slate-700 rounded-xl text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  onClick={handleActionWithReasonSubmit}
                  disabled={submittingAction || reasonText.trim().length < 5}
                  className="py-2 bg-orange-600 text-white rounded-xl text-xs font-bold disabled:opacity-50"
                >
                  {submittingAction ? 'Applying...' : 'Confirm Action'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Change Plan Modal */}
        {changePlanSub && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl text-xs">
              <h3 className="font-bold text-sm">Change Subscription Plan</h3>
              <div>
                <label className="label mb-1">Target Plan</label>
                <select
                  value={targetPlanId}
                  onChange={(e) => setTargetPlanId(e.target.value)}
                  className="w-full p-2 bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (₹{p.monthlyPrice}/mo)
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['monthly', 'yearly'] as const).map((interval) => (
                  <button
                    key={interval}
                    type="button"
                    onClick={() => setTargetInterval(interval)}
                    className={`py-1.5 rounded-lg font-bold capitalize border ${
                      targetInterval === interval
                        ? 'bg-orange-600 text-white border-orange-600'
                        : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {interval}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  onClick={() => setChangePlanSub(null)}
                  className="py-2 bg-slate-100 dark:bg-slate-700 rounded-xl font-bold"
                >
                  Cancel
                </button>
                <button
                  onClick={handleChangePlanSubmit}
                  disabled={savingPlanChange}
                  className="py-2 bg-orange-600 text-white rounded-xl font-bold"
                >
                  {savingPlanChange ? 'Updating...' : 'Apply Plan'}
                </button>
              </div>
            </div>
          </div>
        )}

        <AppDialog
          visible={dialog.visible}
          type="confirm"
          title={dialog.title}
          message={dialog.message}
          onConfirm={dialog.onConfirm || (() => setDialog((d) => ({ ...d, visible: false })))}
          onCancel={() => setDialog((d) => ({ ...d, visible: false }))}
        />
      </div>
    );
  }

  // ══════════════════ USERS LIST + PAGINATION + FILTERS VIEW ════════════════
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Users size={22} className="text-orange-500" />
            <span>User &amp; Account Directory</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Indexed server-side search, multi-filters &amp; cursor/page pagination ({pagination.total} matching accounts).
          </p>
        </div>

        <button
          onClick={() => setShowAdvancedFilters((s) => !s)}
          className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <SlidersHorizontal size={14} className="text-orange-500" />
          <span>{showAdvancedFilters ? 'Hide Date Filters' : 'Date & Plan Filters'}</span>
        </button>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-xl text-xs border ${
            notice.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Primary Search + Filter Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
        <div className="relative lg:col-span-2">
          <Search size={15} className="absolute left-3.5 top-2.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Email, Name, User ID or Subscription Status..."
            className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-orange-500"
          />
        </div>

        <select
          value={verificationFilter}
          onChange={(e) => {
            setVerificationFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
        >
          <option value="">Verification: All</option>
          <option value="verified">Verified Email</option>
          <option value="unverified">Unverified Email</option>
        </select>

        <select
          value={accountFilter}
          onChange={(e) => {
            setAccountFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
        >
          <option value="">Account: All</option>
          <option value="active">Active</option>
          <option value="pending">Unverified / Pending</option>
          <option value="suspended">Suspended</option>
          <option value="deleted">Deleted</option>
        </select>

        <select
          value={subStatusFilter}
          onChange={(e) => {
            setSubStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
        >
          <option value="">Subscription: All</option>
          <option value="active">Active</option>
          <option value="trialing">Trialing</option>
          <option value="expired">Expired</option>
          <option value="cancelled">Cancelled</option>
          <option value="pending_payment">Pending Payment</option>
          <option value="payment_submitted">Payment Submitted</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {/* Expandable Plan & Date Filters */}
      {showAdvancedFilters && (
        <div className="bg-white dark:bg-slate-800/70 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <div>
            <label className="text-[10px] uppercase text-slate-400 font-bold block mb-1">Plan</label>
            <select
              value={planFilter}
              onChange={(e) => {
                setPlanFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              <option value="">All Plans</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase text-slate-400 font-bold block mb-1">Registered From</label>
            <input
              type="date"
              value={registeredFrom}
              onChange={(e) => {
                setRegisteredFrom(e.target.value);
                setPage(1);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="text-[10px] uppercase text-slate-400 font-bold block mb-1">Registered To</label>
            <input
              type="date"
              value={registeredTo}
              onChange={(e) => {
                setRegisteredTo(e.target.value);
                setPage(1);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="text-[10px] uppercase text-slate-400 font-bold block mb-1">Expiry From</label>
            <input
              type="date"
              value={expiryFrom}
              onChange={(e) => {
                setExpiryFrom(e.target.value);
                setPage(1);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="text-[10px] uppercase text-slate-400 font-bold block mb-1">Expiry To</label>
            <input
              type="date"
              value={expiryTo}
              onChange={(e) => {
                setExpiryTo(e.target.value);
                setPage(1);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
        </div>
      )}

      {/* Users Table */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-11 bg-slate-100 dark:bg-slate-700/40 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            No users matched the active search and filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Email Verified</th>
                  <th className="py-3 px-4">Account Status</th>
                  <th className="py-3 px-4">Plan &amp; Sub Status</th>
                  <th className="py-3 px-4">Registered / Last Login</th>
                  <th className="py-3 px-4">Expiry</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20 transition">
                    <td className="py-3 px-4">
                      <button
                        onClick={() => loadUserDetail(u.id)}
                        className="font-bold text-slate-900 dark:text-slate-100 hover:text-orange-500 text-left"
                      >
                        {u.name}
                      </button>
                      <div className="text-[11px] text-slate-400">{u.email}</div>
                      <div className="text-[10px] font-mono text-slate-400">{u.id}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                          u.verificationStatus === 'verified'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : 'bg-amber-500/10 text-amber-500'
                        }`}
                      >
                        {u.verificationStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                          u.accountStatus === 'active'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : 'bg-red-500/10 text-red-500'
                        }`}
                      >
                        {u.accountStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 block">
                        {u.currentPlanName}
                      </span>
                      <span className="text-[10px] uppercase font-bold text-orange-500">
                        {u.subscriptionStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-500">
                      <div>Reg: {new Date(u.createdAt).toLocaleDateString()}</div>
                      <div>Login: {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : 'Never'}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-500">
                      {u.subscriptionExpiry ? new Date(u.subscriptionExpiry).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => loadUserDetail(u.id)}
                        className="px-2.5 py-1 bg-slate-100 dark:bg-slate-700 hover:bg-orange-600 hover:text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition"
                      >
                        <Eye size={13} /> Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Server-Side Pagination Footer */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value) as 10 | 25 | 50 | 100);
                setPage(1);
              }}
              className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-bold"
            >
              {[10, 25, 50, 100].map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
            <span>
              Total: <strong>{pagination.total}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span>
              Page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong>
            </span>
            <button
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-orange-500"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-orange-500"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
