import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import {
  DollarSign,
  Search,
  Plus,
  RefreshCw,
  X,
  AlertTriangle,
} from 'lucide-react';
import { SaaSPayment, SaaSCustomer, SaaSPlan } from '../../../shared/src/types';

interface Props {
  plans: SaaSPlan[];
  customers: SaaSCustomer[];
  onRefresh: () => void;
}

export function PaymentsModule({ plans, customers, onRefresh }: Props) {
  const [payments, setPayments] = useState<SaaSPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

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

  const loadPayments = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getPayments(statusFilter, search);
      setPayments(res.payments || []);
    } catch (err) {
      console.error('Failed to load payments:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      loadPayments();
    }, 250);
    return () => clearTimeout(t);
  }, [statusFilter, search]);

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

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <DollarSign size={22} className="text-emerald-500" />
            <span>Payments & Financial Accounting</span>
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

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3.5 top-3 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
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
              onClick={() => setStatusFilter(item.value)}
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
      </div>

      {/* ── Record Manual Payment Modal ────────────────────────────────────── */}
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
    </div>
  );
}
