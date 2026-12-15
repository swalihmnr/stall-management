import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import { AppDialog } from '../../components/AppDialog';
import { PaginationBar } from '../components/PaginationBar';
import {
  MailCheck,
  RefreshCw,
  Send,
  ShieldCheck,
  Clock,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

interface Props {
  onRefresh: () => void;
}

export function EmailVerificationModule({ onRefresh }: Props) {
  const [filterStatus, setFilterStatus] = useState<'all' | 'unverified' | 'verified'>('unverified');
  const [users, setUsers] = useState<any[]>([]);
  const [challenges, setChallenges] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 25 | 50 | 100>(25);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Manual verification modal
  const [manualUser, setManualUser] = useState<any | null>(null);
  const [manualReason, setManualReason] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);

  const [dialog, setDialog] = useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm?: () => void;
  }>({ visible: false, title: '', message: '' });

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getEmailVerifications(
        filterStatus === 'all' ? '' : filterStatus,
        page,
        limit
      );
      setUsers(res.users || []);
      setChallenges(res.challenges || []);
      setTotal(res.pagination?.total || 0);
      setTotalPages(res.pagination?.totalPages || 1);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Failed to load verification data' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [filterStatus, page, limit]);

  const handleResend = (user: any) => {
    setDialog({
      visible: true,
      title: 'Resend Verification OTP',
      message: `Send a fresh 6-digit verification code to ${user.email}?`,
      onConfirm: async () => {
        setDialog((d) => ({ ...d, visible: false }));
        setBusyId(user.id);
        setNotice(null);
        try {
          const res = await adminApi.resendUserVerification(user.id);
          setNotice({
            type: 'ok',
            text: res.emailSent
              ? `Verification email queued to ${user.email}.`
              : `OTP challenge generated for ${user.email} (SMTP not configured on server).`,
          });
          await loadData();
        } catch (err: any) {
          setNotice({ type: 'err', text: err.message || 'Could not resend verification' });
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const handleManualVerify = async () => {
    if (!manualUser || manualReason.trim().length < 5) {
      setNotice({ type: 'err', text: 'Enter an audit reason of at least 5 characters.' });
      return;
    }
    setSubmittingManual(true);
    setNotice(null);
    try {
      await adminApi.verifyUserManual(manualUser.id, manualReason.trim());
      setManualUser(null);
      setManualReason('');
      setNotice({ type: 'ok', text: `${manualUser.email} verified manually and logged.` });
      await loadData();
      onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Manual verification failed' });
    } finally {
      setSubmittingManual(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <MailCheck size={22} className="text-orange-500" />
            <span>Email Verification Center</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Audit customer verification status, resend OTP challenges, and review recent verification logs.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {(['unverified', 'verified', 'all'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => {
                setFilterStatus(tab);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize border transition ${
                filterStatus === tab
                  ? 'bg-orange-600 text-white border-orange-600'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
            notice.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Accounts Table */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/60 flex items-center justify-between text-xs">
          <span className="font-bold text-slate-700 dark:text-slate-200">
            Customer Verification Queue ({total})
          </span>
          <button
            onClick={loadData}
            className="text-slate-400 hover:text-orange-500 p-1 rounded-lg transition"
            title="Refresh"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>

        {loading ? (
          <div className="p-6 space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 dark:bg-slate-700/40 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            No accounts matching this verification filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 uppercase text-[10px] font-bold">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Verification</th>
                  <th className="py-3 px-4">Verified At</th>
                  <th className="py-3 px-4">Registered</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{u.name}</div>
                      <div className="text-[11px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          u.verificationStatus === 'verified'
                            ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                        }`}
                      >
                        {u.verificationStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500">
                      {u.verifiedAt ? new Date(u.verifiedAt).toLocaleString() : '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-500">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {u.verificationStatus !== 'verified' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleResend(u)}
                            disabled={busyId === u.id}
                            className="px-2.5 py-1 bg-slate-700 hover:bg-slate-600 text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1"
                          >
                            <Send size={11} /> Resend OTP
                          </button>
                          <button
                            onClick={() => {
                              setManualUser(u);
                              setManualReason('');
                            }}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1"
                          >
                            <ShieldCheck size={11} /> Verify Manually
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-emerald-500 font-semibold">Verified</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          page={page}
          limit={limit}
          total={total}
          totalPages={totalPages}
          onPageChange={setPage}
          onLimitChange={(next) => {
            setLimit(next);
            setPage(1);
          }}
        />
      </div>

      {/* Recent OTP Challenges Log */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/60 flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
          <Clock size={14} className="text-orange-500" />
          <span>Recent Verification Challenges (Hashed, Non-Sensitive Metadata)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 uppercase text-[10px] font-bold">
              <tr>
                <th className="py-2.5 px-4">Email</th>
                <th className="py-2.5 px-4">Purpose</th>
                <th className="py-2.5 px-4">Attempts</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Expires</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {challenges.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    No active or recent verification challenges.
                  </td>
                </tr>
              ) : (
                challenges.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-4 font-medium">{c.email}</td>
                    <td className="py-2.5 px-4 font-mono text-[10px]">{c.purpose || 'customer_email_verification'}</td>
                    <td className="py-2.5 px-4">
                      {c.attempts}/{c.maxAttempts}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          c.consumedAt
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : c.isUsed || new Date(c.expiresAt) < new Date()
                            ? 'bg-slate-500/10 text-slate-400'
                            : 'bg-amber-500/10 text-amber-500'
                        }`}
                      >
                        {c.consumedAt
                          ? 'Consumed'
                          : c.isUsed
                          ? 'Invalidated'
                          : new Date(c.expiresAt) < new Date()
                          ? 'Expired'
                          : 'Active'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">
                      {new Date(c.expiresAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manual Verify Modal */}
      {manualUser && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              Manual Verification: {manualUser.email}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              This action is permanently recorded in audit logs. Provide a mandatory justification.
            </p>
            <textarea
              rows={3}
              value={manualReason}
              onChange={(e) => setManualReason(e.target.value)}
              placeholder="e.g. Verified customer stall ownership via phone & GST document..."
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setManualUser(null)}
                className="py-2 bg-slate-100 dark:bg-slate-700 rounded-xl text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleManualVerify}
                disabled={submittingManual || manualReason.trim().length < 5}
                className="py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold disabled:opacity-50"
              >
                {submittingManual ? 'Verifying...' : 'Confirm Verification'}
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
        confirmLabel="Send"
        onConfirm={dialog.onConfirm || (() => setDialog((d) => ({ ...d, visible: false })))}
        onCancel={() => setDialog((d) => ({ ...d, visible: false }))}
      />
    </div>
  );
}

