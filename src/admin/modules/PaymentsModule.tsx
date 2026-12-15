import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import {
  DollarSign,
  Search,
  Plus,
  RefreshCw,
  X,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Clock,
} from 'lucide-react';
import { SaaSPayment, SaaSCustomer, SaaSPlan } from '../../../shared/src/types';
import { PaginationBar } from '../components/PaginationBar';

interface Props {
  plans: SaaSPlan[];
  customers: SaaSCustomer[];
  onRefresh: () => void;
}

type Tab = 'all' | 'pending-approvals';

export function PaymentsModule({ plans, customers, onRefresh }: Props) {
  const [activeTab, setActiveTab] = useState<Tab>('all');

  // ── All Payments tab state ────────────────────────────────────────────────
  const [payments, setPayments] = useState<SaaSPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 25 | 50 | 100>(25);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });

  // Manual payment modal state
  const [showManualModal, setShowManualModal] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [billingInterval, setBillingInterval] = useState('monthly');
  const [amount, setAmount] = useState('299');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── Pending Approvals tab state ───────────────────────────────────────────
  const [pendingPayments, setPendingPayments] = useState<any[]>([]);
  const [loadingPending, setLoadingPending] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectPaymentId, setRejectPaymentId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);

  // ── Data loaders ──────────────────────────────────────────────────────────
  const loadPayments = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getPayments(statusFilter, search, page, limit);
      setPayments(res.payments || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err) {
      console.error('Failed to load payments:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchPendingPayments = async () => {
    setLoadingPending(true);
    try {
      const res = await adminApi.getPendingPayments();
      setPendingPayments(res.payments || []);
    } catch (err) {
      console.error('Failed to fetch pending payments:', err);
    } finally {
      setLoadingPending(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      loadPayments();
    }, 250);
    return () => clearTimeout(t);
  }, [statusFilter, search, page, limit]);

  useEffect(() => {
    fetchPendingPayments();
  }, []);

  // ── Manual payment handlers ───────────────────────────────────────────────
  const handlePlanChange = (planId: string) => {
    setSelectedPlanId(planId);
    const plan = plans.find((p) => p.id === planId);
    if (plan) {
      setAmount(billingInterval === 'yearly' ? String(plan.yearlyPrice) : String(plan.monthlyPrice));
    }
  };

  const handleIntervalChange = (interval: string) => {
    setBillingInterval(interval);
    const plan = plans.find((p) => p.id === selectedPlanId);
    if (plan) {
      setAmount(interval === 'yearly' ? String(plan.yearlyPrice) : String(plan.monthlyPrice));
    }
  };

  const handleRecordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomerId || !selectedPlanId || !amount) {
      setError('Please choose a customer, plan, and amount');
      return;
    }

    setRecording(true);
    setError(null);
    try {
      await adminApi.recordManualPayment({
        customerId: selectedCustomerId,
        planId: selectedPlanId,
        billingInterval,
        amount: parseFloat(amount),
        paymentMethod,
        transactionReference: reference,
        notes,
      });

      setShowManualModal(false);
      await loadPayments();
      onRefresh();
      alert('Manual payment recorded successfully and subscription updated!');
    } catch (err: any) {
      setError(err.message || 'Failed to record manual payment');
    } finally {
      setRecording(false);
    }
  };

  // ── Pending approval handlers ─────────────────────────────────────────────
  const handleApprovePayment = async (paymentId: string) => {
    if (!window.confirm('Approve this payment and activate the customer subscription?')) return;
    setProcessingId(paymentId);
    try {
      const data = await adminApi.approvePayment(paymentId);
      if (data.success) {
        alert('Payment approved. Subscription activated!');
        fetchPendingPayments();
        onRefresh();
      } else {
        alert(`Error: ${data.error}`);
      }
    } catch (err) {
      alert('Failed to approve payment. Check server connection.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectPayment = async () => {
    if (!rejectPaymentId || !rejectionReason.trim()) return;
    setProcessingId(rejectPaymentId);
    try {
      const data = await adminApi.rejectPayment(rejectPaymentId, rejectionReason);
      if (data.success) {
        alert('Payment rejected.');
        setRejectDialogOpen(false);
        setRejectionReason('');
        setRejectPaymentId(null);
        fetchPendingPayments();
      } else {
        alert(`Error: ${data.error}`);
      }
    } catch (err) {
      alert('Failed to reject payment.');
    } finally {
      setProcessingId(null);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <DollarSign size={22} className="text-emerald-500" />
            <span>Payments &amp; Financial Accounting</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Monitor online Razorpay checkouts, receipts, and record manual payments
          </p>
        </div>

        <button
          onClick={() => {
            if (customers.length > 0) setSelectedCustomerId(customers[0].id);
            if (plans.length > 0) {
              setSelectedPlanId(plans[0].id);
              setAmount(String(plans[0].monthlyPrice));
            }
            setShowManualModal(true);
          }}
          className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm self-start sm:self-auto"
        >
          <Plus size={15} />
          <span>Record Manual Payment</span>
        </button>
      </div>

      {/* ── Tabs ── */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-slate-700/60">
        <button
          onClick={() => setActiveTab('all')}
          className={`px-4 py-2.5 text-xs font-bold rounded-t-lg transition border-b-2 -mb-px ${
            activeTab === 'all'
              ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
          }`}
        >
          All Payments
        </button>
        <button
          onClick={() => setActiveTab('pending-approvals')}
          className={`px-4 py-2.5 text-xs font-bold rounded-t-lg transition border-b-2 -mb-px flex items-center gap-1.5 ${
            activeTab === 'pending-approvals'
              ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
          }`}
        >
          <Clock size={13} />
          Pending Approvals
          {pendingPayments.length > 0 && (
            <span className="bg-amber-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full leading-none">
              {pendingPayments.length}
            </span>
          )}
        </button>
      </div>

      {/* ══════════════════ ALL PAYMENTS TAB ══════════════════ */}
      {activeTab === 'all' && (
        <>
          {/* Filter and Search Bar */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3.5 top-3 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by customer, receipt number, or reference..."
                className="w-full pl-10 pr-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-emerald-500 transition"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {[
                { label: 'All', value: '' },
                { label: 'Successful', value: 'successful' },
                { label: 'Pending', value: 'pending' },
                { label: 'Failed', value: 'failed' },
                { label: 'Refunded', value: 'refunded' },
              ].map((item) => (
                <button
                  key={item.label}
                  onClick={() => {
                    setStatusFilter(item.value);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                    statusFilter === item.value
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/60 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Payments Table */}
          <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
            {loading ? (
              <div className="py-16 text-center text-slate-400 text-xs">
                <RefreshCw size={20} className="animate-spin text-emerald-500 mx-auto mb-2" />
                Loading financial records...
              </div>
            ) : payments.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-xs">
                No payment records found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Receipt #</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Plan</th>
                      <th className="py-3 px-4">Amount</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Reference</th>
                      <th className="py-3 px-4">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20 transition">
                        <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">
                          {p.receiptNumber}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{p.customerName}</div>
                          <div className="text-[11px] text-slate-400">{p.customerEmail}</div>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-700 dark:text-slate-300">
                          {p.planName}
                        </td>
                        <td className="py-3 px-4 font-black text-emerald-600 dark:text-emerald-400 text-sm">
                          ₹{p.amount}
                        </td>
                        <td className="py-3 px-4 uppercase font-bold text-[10px] text-slate-600 dark:text-slate-400">
                          <span className="bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded">
                            {p.paymentMethod}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                              p.status === 'successful'
                                ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                                : p.status === 'pending'
                                ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                                : 'bg-red-500/10 text-red-500 border border-red-500/20'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 max-w-[150px] truncate" title={p.transactionReference}>
                          {p.transactionReference}
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {new Date(p.createdAt).toLocaleDateString()}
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
        </>
      )}

      {/* ══════════════════ PENDING APPROVALS TAB ══════════════════ */}
      {activeTab === 'pending-approvals' && (
        <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
          {/* Tab header with refresh */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-700/60">
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Payments awaiting admin approval
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Review customer-submitted payment proofs and approve or reject subscriptions
              </p>
            </div>
            <button
              onClick={fetchPendingPayments}
              disabled={loadingPending}
              className="p-1.5 rounded-xl text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 transition"
              title="Refresh"
            >
              <RefreshCw size={15} className={loadingPending ? 'animate-spin' : ''} />
            </button>
          </div>

          {loadingPending ? (
            <div className="py-16 text-center text-slate-400 text-xs">
              <RefreshCw size={20} className="animate-spin text-emerald-500 mx-auto mb-2" />
              Loading pending approvals...
            </div>
          ) : pendingPayments.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-xs">
              <CheckCircle size={28} className="text-emerald-400 mx-auto mb-2" />
              No pending payments requiring approval.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Plan</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Method / Ref</th>
                    <th className="py-3 px-4">Proof Note</th>
                    <th className="py-3 px-4">Submitted</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pendingPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20 transition">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {p.customerName || p.customer?.name || '—'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {p.customerEmail || p.customer?.email || ''}
                        </div>
                        {(p.isEmailVerified === false || p.customer?.isEmailVerified === false) && (
                          <span className="inline-block mt-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500 border border-amber-500/20">
                            Email Unverified
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-700 dark:text-slate-300">
                        {p.planName || p.plan?.name || '—'}
                      </td>
                      <td className="py-3 px-4 font-black text-emerald-600 dark:text-emerald-400 text-sm whitespace-nowrap">
                        ₹{p.amount}
                      </td>
                      <td className="py-3 px-4">
                        <span className="bg-slate-100 dark:bg-slate-700 uppercase font-bold text-[10px] px-2 py-0.5 rounded block mb-1 w-fit">
                          {p.paymentMethod}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 max-w-[130px] truncate block" title={p.transactionReference}>
                          {p.transactionReference || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 max-w-[160px]">
                        {p.proofNote || p.notes || <span className="text-slate-300 dark:text-slate-600 italic">none</span>}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {new Date(p.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 justify-end">
                          <button
                            onClick={() => handleApprovePayment(p.id)}
                            disabled={processingId === p.id}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-xl text-[10px] font-bold transition flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {processingId === p.id ? (
                              <RefreshCw size={11} className="animate-spin" />
                            ) : (
                              <CheckCircle size={11} />
                            )}
                            Approve
                          </button>
                          <button
                            onClick={() => {
                              setRejectPaymentId(p.id);
                              setRejectionReason('');
                              setRejectDialogOpen(true);
                            }}
                            disabled={processingId === p.id}
                            className="px-3 py-1.5 bg-red-600 hover:bg-red-500 active:scale-95 text-white rounded-xl text-[10px] font-bold transition flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <XCircle size={11} />
                            Reject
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
      )}

      {/* ── Record Manual Payment Modal ─────────────────────────────────────── */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                Record Manual Payment
              </h3>
              <button
                onClick={() => setShowManualModal(false)}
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

            <form onSubmit={handleRecordSubmit} className="space-y-3 text-xs">
              <div>
                <label className="label mb-1">Select Customer</label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="input text-xs"
                  required
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.email})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label mb-1">Select Plan</label>
                <select
                  value={selectedPlanId}
                  onChange={(e) => handlePlanChange(e.target.value)}
                  className="input text-xs"
                  required
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Monthly: ₹{p.monthlyPrice} / Yearly: ₹{p.yearlyPrice})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label mb-1">Billing Interval</label>
                  <select
                    value={billingInterval}
                    onChange={(e) => handleIntervalChange(e.target.value)}
                    className="input text-xs"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
                <div>
                  <label className="label mb-1">Amount Paid (₹)</label>
                  <input
                    type="number"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="input text-xs font-bold"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="input text-xs uppercase"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI (GPay/PhonePe)</option>
                    <option value="manual_bank_transfer">Direct Bank Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="label mb-1">Reference / UTR #</label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. UPI-123456"
                    className="input text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="label mb-1">Admin Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Paid in cash at stall on 16 Nov"
                  className="input text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={recording}
                  className="py-2.5 bg-emerald-600 text-white rounded-xl font-bold"
                >
                  {recording ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Reject Payment Dialog ───────────────────────────────────────────── */}
      {rejectDialogOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-base text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <XCircle size={16} className="text-red-500" />
                Reject Payment
              </h3>
              <button
                onClick={() => {
                  setRejectDialogOpen(false);
                  setRejectionReason('');
                  setRejectPaymentId(null);
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="label mb-1">
                  Reason for rejection <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="e.g. Transaction reference not found in bank records..."
                  rows={3}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/60 rounded-xl text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-red-500 transition resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => {
                    setRejectDialogOpen(false);
                    setRejectionReason('');
                    setRejectPaymentId(null);
                  }}
                  className="py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRejectPayment}
                  disabled={!rejectionReason.trim() || processingId === rejectPaymentId}
                  className="py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl font-bold disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                >
                  {processingId === rejectPaymentId ? (
                    <RefreshCw size={13} className="animate-spin" />
                  ) : null}
                  Confirm Reject
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
