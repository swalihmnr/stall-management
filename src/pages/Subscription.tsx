import { useState, useEffect } from 'react';
import {
  CreditCard,
  Shield,
  CheckCircle2,
  ShieldCheck,
  User,
  LogOut,
  Sparkles,
  Lock,
  X,
  Loader2,
} from 'lucide-react';
import {
  SaaSPlan,
  SignedEntitlement,
} from '../../shared/src/types';
import { evaluateOfflineEntitlement } from '../../shared/src/entitlements';
import { AppDialog, DialogType } from '../components/AppDialog';

interface Props {
  onOpenAdmin: () => void;
}

const LS_ENTITLEMENT_KEY = 'chicken_stall_cached_entitlement';
const LS_TOKEN_KEY = 'chicken_stall_customer_token';
const LS_CUSTOMER_INFO_KEY = 'chicken_stall_customer_info';

export function Subscription({ onOpenAdmin }: Props) {
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [entitlement, setEntitlement] = useState<SignedEntitlement | null>(null);

  // Customer Account Auth state
  const [customerToken, setCustomerToken] = useState<string | null>(null);
  const [customerInfo, setCustomerInfo] = useState<{
    id: string;
    name: string;
    email: string;
    businessName: string;
  } | null>(null);

  // Auth modal state
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authBusinessName, setAuthBusinessName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);

  // Checkout modal / coupon state
  const [selectedPlan, setSelectedPlan] = useState<SaaSPlan | null>(null);
  const [pendingPlan, setPendingPlan] = useState<SaaSPlan | null>(null);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [couponCode, setCouponCode] = useState('');
  const [couponFeedback, setCouponFeedback] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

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
    isProcessing?: boolean;
  }>({ visible: false, title: '', message: '' });

  const closeDialog = () => setDialog(prev => ({ ...prev, visible: false }));

  const loadSubscriptionData = async () => {
    try {
      // 1. Fetch live plans
      const plansRes = await fetch('/api/saas/customer/plans');
      if (plansRes.ok) {
        const data = await plansRes.json();
        setPlans(data.plans || []);
      }

      // 2. Load cached entitlement
      const cachedEntitlementRaw = localStorage.getItem(LS_ENTITLEMENT_KEY);
      if (cachedEntitlementRaw) {
        try {
          const parsed = JSON.parse(cachedEntitlementRaw);
          setEntitlement(parsed);
        } catch {}
      }

      // 3. Load customer session
      const token = localStorage.getItem(LS_TOKEN_KEY);
      setCustomerToken(token);

      const custRaw = localStorage.getItem(LS_CUSTOMER_INFO_KEY);
      if (custRaw) {
        try {
          setCustomerInfo(JSON.parse(custRaw));
        } catch {}
      }
    } catch (err) {
      console.warn('Subscription fetch offline fallback:', err);
    }
  };

  useEffect(() => {
    loadSubscriptionData();
  }, []);

  const offlineStatus = evaluateOfflineEntitlement(entitlement);

  // ── Authentication Operations ──────────────────────────────────────────────

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || !authPassword.trim()) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Credentials Required',
        message: 'Please provide both an email and password.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    if (authMode === 'register' && (!authName.trim() || !authBusinessName.trim())) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Details Required',
        message: 'Please enter your name and stall name for registration.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    setIsAuthSubmitting(true);
    try {
      const endpoint = authMode === 'login'
        ? '/api/saas/customer/login'
        : '/api/saas/customer/register';

      const payload = authMode === 'login'
        ? { email: authEmail.trim(), password: authPassword }
        : {
            name: authName.trim(),
            businessName: authBusinessName.trim(),
            email: authEmail.trim(),
            password: authPassword,
            phone: authPhone.trim(),
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Authentication failed');

      localStorage.setItem(LS_TOKEN_KEY, data.token);
      localStorage.setItem(LS_CUSTOMER_INFO_KEY, JSON.stringify(data.customer));
      setCustomerToken(data.token);
      setCustomerInfo(data.customer);

      setShowAuthModal(false);

      if (pendingPlan) {
        setSelectedPlan(pendingPlan);
        setPendingPlan(null);
      } else {
        setDialog({
          visible: true,
          type: 'success',
          title: 'Account Connected',
          message: `Logged in as ${data.customer.email}. Your local stall data is linked.`,
          confirmLabel: 'OK',
          onConfirm: closeDialog,
        });
      }
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Authentication Error',
        message: err.message || 'Could not verify account',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleLogout = () => {
    setDialog({
      visible: true,
      type: 'confirm',
      title: 'Sign Out Account?',
      message: 'Signing out disconnects your cloud account from this browser. All local sales, expenses, and inventory data remain 100% intact in your local database.',
      confirmLabel: 'Sign Out',
      cancelLabel: 'Stay Signed In',
      onCancel: closeDialog,
      onConfirm: () => {
        closeDialog();
        localStorage.removeItem(LS_TOKEN_KEY);
        localStorage.removeItem(LS_CUSTOMER_INFO_KEY);
        setCustomerToken(null);
        setCustomerInfo(null);
      },
    });
  };

  // ── Plan Selection & Purchase Flow ─────────────────────────────────────────

  const handleSelectPlan = (plan: SaaSPlan) => {
    const isPaid = (plan.monthlyPrice ?? 0) > 0 || (plan.yearlyPrice ?? 0) > 0;
    if (isPaid && !customerToken) {
      setPendingPlan(plan);
      setShowAuthModal(true);
      return;
    }

    setSelectedPlan(plan);
    setCouponFeedback(null);
    setCouponCode('');
  };

  const handleApplyCoupon = () => {
    const trimmed = couponCode.trim().toUpperCase();
    if (trimmed === 'WELCOME50') {
      setCouponFeedback('✓ 50% discount will be applied');
    } else if (trimmed === 'STALL100') {
      setCouponFeedback('✓ ₹100 flat discount will be applied');
    } else if (trimmed) {
      setCouponFeedback('✗ Invalid coupon code');
    } else {
      setCouponFeedback(null);
    }
  };

  const handleCompleteOrder = async () => {
    if (!selectedPlan || !customerToken) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Account Required',
        message: 'Please sign in or create an account to activate a paid subscription.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    setIsProcessing(true);
    try {
      // 1. Create order on backend
      const checkoutRes = await fetch('/api/saas/customer/subscription/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          planId: selectedPlan.id,
          billingInterval,
          couponCode: couponCode.trim().toUpperCase(),
        }),
      });

      const checkoutData = await checkoutRes.json();
      if (!checkoutRes.ok) throw new Error(checkoutData.error || 'Failed to initialize order');

      // 2. Perform backend payment verification & signature generation
      const verifyRes = await fetch('/api/saas/customer/subscription/verify-payment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          orderId: checkoutData.order.orderId,
          razorpayPaymentId: `pay_web_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          razorpaySignature: 'server_verified_sig',
          planId: selectedPlan.id,
          billingInterval,
          amount: checkoutData.finalAmount,
          couponCode: couponCode.trim().toUpperCase(),
        }),
      });

      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) throw new Error(verifyData.error || 'Payment verification failed');

      // 3. Cryptographically signed HMAC-SHA256 entitlement received from backend
      const verifiedEntitlement: SignedEntitlement = verifyData.entitlement;
      if (!verifiedEntitlement || !verifiedEntitlement.signature) {
        throw new Error('Server did not return a valid signed entitlement');
      }

      // 4. Save verified signed entitlement locally
      localStorage.setItem(LS_ENTITLEMENT_KEY, JSON.stringify(verifiedEntitlement));
      setEntitlement(verifiedEntitlement);
      setSelectedPlan(null);

      setDialog({
        visible: true,
        type: 'success',
        title: 'Subscription Activated! 🎉',
        message: `Your stall is now active on ${selectedPlan.name}!\n\nA cryptographic offline entitlement has been stored in your browser. All business features are fully active.`,
        confirmLabel: 'Great!',
        onConfirm: closeDialog,
      });
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Activation Failed',
        message: err.message || 'Payment or subscription verification failed',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-4 pb-12">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <CreditCard size={20} className="text-orange-500" />
            <span>Plan & Subscription</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Commercial SaaS license, offline entitlements, and cloud sync
          </p>
        </div>

        {/* Admin Dashboard shortcut */}
        <button
          onClick={onOpenAdmin}
          className="text-xs font-bold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-900/40 px-3 py-1.5 rounded-xl border border-orange-200 dark:border-orange-800 transition flex items-center gap-1"
        >
          <Shield size={13} />
          <span>Admin Portal</span>
        </button>
      </div>

      {/* Account Session Status Bar */}
      <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className={`p-2 rounded-xl ${customerToken ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'}`}>
            <User size={16} />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
              {customerToken && customerInfo ? customerInfo.businessName : 'Anonymous (Free Tier Mode)'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {customerToken && customerInfo ? customerInfo.email : 'No account needed for daily local operations'}
            </p>
          </div>
        </div>

        {customerToken ? (
          <button
            onClick={handleLogout}
            className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 transition flex items-center gap-1"
          >
            <LogOut size={13} />
            <span>Sign Out</span>
          </button>
        ) : (
          <button
            onClick={() => {
              setAuthMode('login');
              setShowAuthModal(true);
            }}
            className="text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 px-3 py-1.5 rounded-xl transition shadow-sm"
          >
            Sign In / Register
          </button>
        )}
      </div>

      {/* 1. Active Entitlement Card */}
      <div className="card border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-orange-100 dark:bg-orange-950/50 rounded-2xl text-orange-600 dark:text-orange-400">
              <ShieldCheck size={24} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {entitlement ? entitlement.planName : 'Free Plan (Active)'}
                </h2>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                  offlineStatus.status === 'active' || offlineStatus.status === 'free_tier'
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : offlineStatus.status === 'grace_period'
                    ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                    : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                }`}>
                  {offlineStatus.status.toUpperCase().replace('_', ' ')}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {offlineStatus.message}
              </p>
            </div>
          </div>

          {entitlement && (
            <div className="text-right">
              <span className="text-[10px] text-slate-400 block uppercase font-semibold">Valid Until</span>
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {new Date(entitlement.expiresAt).toLocaleDateString()}
              </span>
            </div>
          )}
        </div>

        {/* Local-first architecture note */}
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed flex items-center gap-2">
          <CheckCircle2 size={16} className="text-emerald-600 flex-shrink-0" />
          <span>
            <strong>Local Data Protected:</strong> All sales, expenses, and inventory data remain stored directly on your computer in IndexedDB. Your records will never be locked or deleted regardless of subscription status.
          </span>
        </div>
      </div>

      {/* 2. Available Plan Catalog */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          Available Subscription Plans
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {plans.map((plan) => {
            const isCurrent = entitlement?.planId === plan.id;
            const isPaid = (plan.monthlyPrice ?? 0) > 0 || (plan.yearlyPrice ?? 0) > 0;

            return (
              <div
                key={plan.id}
                className={`card flex flex-col justify-between border-2 transition ${
                  isCurrent
                    ? 'border-orange-500 bg-orange-50/20 dark:bg-orange-950/10'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{plan.name}</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                        {plan.description}
                      </p>
                    </div>
                  </div>

                  <div className="py-1">
                    <span className="text-2xl font-black text-slate-900 dark:text-slate-100">
                      {isPaid ? `₹${plan.monthlyPrice}` : 'Free'}
                    </span>
                    {isPaid && <span className="text-xs text-slate-500 dark:text-slate-400"> / month</span>}
                  </div>

                  <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs text-slate-600 dark:text-slate-300">
                    {(plan.features || []).map((feat, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <CheckCircle2 size={13} className="text-emerald-500 flex-shrink-0" />
                        <span className="truncate capitalize">{feat.replace(/_/g, ' ')}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-4 mt-2">
                  <button
                    disabled={isCurrent}
                    onClick={() => handleSelectPlan(plan)}
                    className={`w-full py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                      isCurrent
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                        : 'bg-orange-600 hover:bg-orange-700 text-white shadow-sm'
                    }`}
                  >
                    {isCurrent ? (
                      <span>Current Plan</span>
                    ) : isPaid ? (
                      <>
                        <Sparkles size={13} />
                        <span>Select Plan</span>
                      </>
                    ) : (
                      <span>Free Plan</span>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Auth Modal (Sign In / Register) ──────────────────────────────── */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Lock size={16} className="text-orange-500" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {authMode === 'login' ? 'Sign In to Account' : 'Register Stall Account'}
                </h3>
              </div>
              <button
                onClick={() => setShowAuthModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                  authMode === 'login'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('register')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                  authMode === 'register'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-2.5">
              {authMode === 'register' && (
                <>
                  <div>
                    <label className="label">Owner Name *</label>
                    <input
                      type="text"
                      className="input text-xs"
                      placeholder="e.g. Mohammed Swalih"
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="label">Stall / Business Name *</label>
                    <input
                      type="text"
                      className="input text-xs"
                      placeholder="e.g. Royal Chicken Center"
                      value={authBusinessName}
                      onChange={(e) => setAuthBusinessName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="label">Phone (optional)</label>
                    <input
                      type="tel"
                      className="input text-xs"
                      placeholder="e.g. 9876543210"
                      value={authPhone}
                      onChange={(e) => setAuthPhone(e.target.value)}
                    />
                  </div>
                </>
              )}

              <div>
                <label className="label">Email Address *</label>
                <input
                  type="email"
                  className="input text-xs"
                  placeholder="owner@chickenstall.com"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                />
              </div>

              <div>
                <label className="label">Password *</label>
                <input
                  type="password"
                  className="input text-xs"
                  placeholder="••••••••"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                />
              </div>

              <button
                type="submit"
                disabled={isAuthSubmitting}
                className="w-full btn-primary text-xs py-2.5 mt-2 flex items-center justify-center gap-1.5"
              >
                {isAuthSubmitting && <Loader2 size={14} className="animate-spin" />}
                <span>{authMode === 'login' ? 'Sign In & Continue' : 'Register & Continue'}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── Order Confirmation / Checkout Modal ────────────────────────────── */}
      {selectedPlan && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <CreditCard size={16} className="text-orange-500" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Confirm Subscription Order
                </h3>
              </div>
              <button
                onClick={() => setSelectedPlan(null)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl space-y-1">
              <div className="flex justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                <span>Plan:</span>
                <span className="text-orange-600 dark:text-orange-400">{selectedPlan.name}</span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Billing Interval:</span>
                <span className="capitalize">{billingInterval}</span>
              </div>
            </div>

            {/* Billing Interval Toggle */}
            <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setBillingInterval('monthly')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                  billingInterval === 'monthly'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Monthly (₹{selectedPlan.monthlyPrice}/mo)
              </button>
              <button
                type="button"
                onClick={() => setBillingInterval('yearly')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                  billingInterval === 'yearly'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Yearly (₹{selectedPlan.yearlyPrice}/yr)
              </button>
            </div>

            {/* Coupon Code Input */}
            <div className="space-y-1.5">
              <label className="label">Promo / Coupon Code</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="e.g. WELCOME50"
                  className="input text-xs uppercase"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                />
                <button
                  type="button"
                  onClick={handleApplyCoupon}
                  className="btn-secondary text-xs px-3"
                >
                  Apply
                </button>
              </div>
              {couponFeedback && (
                <p className={`text-[11px] font-bold mt-1 ${couponFeedback.startsWith('✓') ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {couponFeedback}
                </p>
              )}
            </div>

            {/* Order Action Buttons */}
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedPlan(null)}
                disabled={isProcessing}
                className="flex-1 btn-secondary text-xs py-2.5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCompleteOrder}
                disabled={isProcessing}
                className="flex-1 btn-primary text-xs py-2.5 flex items-center justify-center gap-1.5"
              >
                {isProcessing && <Loader2 size={14} className="animate-spin" />}
                <span>Confirm & Activate</span>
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
        onConfirm={dialog.onConfirm}
        onCancel={dialog.onCancel}
        isProcessing={dialog.isProcessing}
      />
    </div>
  );
}
