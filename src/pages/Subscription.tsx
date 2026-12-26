import { useState, useEffect, useCallback } from 'react';
import {
  CreditCard,
  CheckCircle2,
  ShieldCheck,
  User,
  LogOut,
  Sparkles,
  Lock,
  X,
  Loader2,
  Store,
  Plus,
  Smartphone,
  RefreshCw,
  MailCheck,
  Receipt,
  Trash2,
} from 'lucide-react';
import { SignedEntitlement, ShopDeviceInfo } from '../../shared/src/types';
import { evaluateOfflineEntitlement } from '../../shared/src/entitlements';
import { AppDialog, DialogType } from '../components/AppDialog';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import {
  subscriptionApi,
  ApiPlan,
  ShopWithSub,
  LS_ENTITLEMENT_KEY,
  LS_PUBLIC_KEY,
  LS_ACCESS_TOKEN_KEY,
  LS_REFRESH_TOKEN_KEY,
  LS_CUSTOMER_INFO_KEY,
  LS_ACTIVE_SHOP_KEY,
  LS_DEVICE_CRED_KEY,
  getOrCreateWebDeviceId,
  getStoredPublicKey,
} from '../services/subscriptionApi';

interface Props {
  onSignedOut?: () => void;
}

export function Subscription({ onSignedOut }: Props) {
  const [plans, setPlans] = useState<ApiPlan[]>([]);
  const [entitlement, setEntitlement] = useState<SignedEntitlement | null>(null);
  const [publicKeyPem, setPublicKeyPem] = useState<string>(getStoredPublicKey());

  // Customer account state
  const [customerToken, setCustomerToken] = useState<string | null>(
    localStorage.getItem(LS_ACCESS_TOKEN_KEY)
  );
  const [customerInfo, setCustomerInfo] = useState<{
    id: string;
    name: string;
    email: string;
    verificationStatus?: string;
  } | null>(() => {
    try {
      const raw = localStorage.getItem(LS_CUSTOMER_INFO_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  // Multi-shop & License/Device/Payment state
  const [shops, setShops] = useState<ShopWithSub[]>([]);
  const [activeShopId, setActiveShopId] = useState<string>(
    localStorage.getItem(LS_ACTIVE_SHOP_KEY) || ''
  );
  const [devices, setDevices] = useState<ShopDeviceInfo[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [syncingEntitlement, setSyncingEntitlement] = useState(false);

  // Modals
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authShopName, setAuthShopName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);

  // Email OTP state
  const [otpInput, setOtpInput] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);

  // Create Shop modal
  const [showShopModal, setShowShopModal] = useState(false);
  const [newShopName, setNewShopName] = useState('');
  const [newShopCity, setNewShopCity] = useState('');
  const [creatingShop, setCreatingShop] = useState(false);

  // Payment Submission Modal
  const [selectedPlan, setSelectedPlan] = useState<ApiPlan | null>(null);
  const [pendingPlan, setPendingPlan] = useState<ApiPlan | null>(null);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [couponCode, setCouponCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'upi_manual' | 'manual_bank_transfer' | 'cash'>('upi_manual');
  const [txReference, setTxReference] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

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

  const closeDialog = () => setDialog((prev) => ({ ...prev, visible: false }));

  const loadShopDetails = useCallback(async (shopId: string) => {
    if (!shopId) return;
    setSyncingEntitlement(true);
    try {
      const [entRes, devRes, payRes] = await Promise.all([
        subscriptionApi.getShopEntitlement(shopId),
        subscriptionApi.getShopDevices(shopId),
        subscriptionApi.getPaymentHistory(shopId),
      ]);

      if (entRes.publicKeyPem) {
        localStorage.setItem(LS_PUBLIC_KEY, entRes.publicKeyPem);
        setPublicKeyPem(entRes.publicKeyPem);
      }
      if (entRes.entitlement) {
        localStorage.setItem(LS_ENTITLEMENT_KEY, JSON.stringify(entRes.entitlement));
        setEntitlement(entRes.entitlement);
      }
      setDevices(devRes.devices || []);
      setPayments(payRes.payments || []);
    } catch (err) {
      console.warn('Could not refresh online shop license/devices (offline fallback preserved):', err);
    } finally {
      setSyncingEntitlement(false);
    }
  }, []);

  const loadSubscriptionData = useCallback(async () => {
    // 1. Always restore cached entitlement + public key immediately for offline support
    const rawEnt = localStorage.getItem(LS_ENTITLEMENT_KEY);
    if (rawEnt) {
      try {
        setEntitlement(JSON.parse(rawEnt));
      } catch {}
    }

    // 2. Fetch public plans & public verification key
    try {
      const [plansRes, keyRes] = await Promise.all([
        subscriptionApi.getPlans(),
        subscriptionApi.getPublicKey(),
      ]);
      setPlans(plansRes.plans || []);
      if (keyRes.publicKeyPem) {
        localStorage.setItem(LS_PUBLIC_KEY, keyRes.publicKeyPem);
        setPublicKeyPem(keyRes.publicKeyPem);
      }
    } catch (err) {
      console.warn('Public plans offline:', err);
    }

    // 3. If authenticated, load user profile, multi-shop list, and active shop entitlement
    const token = localStorage.getItem(LS_ACCESS_TOKEN_KEY);
    if (!token) return;

    try {
      const [meRes, shopsRes] = await Promise.all([
        subscriptionApi.getMe(),
        subscriptionApi.getShops(),
      ]);
      if (meRes.user) {
        localStorage.setItem(LS_CUSTOMER_INFO_KEY, JSON.stringify(meRes.user));
        setCustomerInfo(meRes.user);
      }
      const list = shopsRes.shops || [];
      setShops(list);

      const resolvedShopId =
        list.find((s) => s.shop._id === localStorage.getItem(LS_ACTIVE_SHOP_KEY))?.shop._id ||
        list[0]?.shop._id ||
        '';
      if (resolvedShopId) {
        localStorage.setItem(LS_ACTIVE_SHOP_KEY, resolvedShopId);
        setActiveShopId(resolvedShopId);
        await loadShopDetails(resolvedShopId);
      }
    } catch (err) {
      console.warn('Authenticated sync failed (offline fallback preserved):', err);
    }
  }, [loadShopDetails]);

  useEffect(() => {
    loadSubscriptionData();
  }, [loadSubscriptionData]);

  const offlineStatus = evaluateOfflineEntitlement(
    entitlement,
    Date.now(),
    publicKeyPem || undefined
  );

  // ── Authentication ──────────────────────────────────────────────────────────
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || !authPassword.trim()) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Credentials Required',
        message: 'Please provide both email and password.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    if (authMode === 'register' && (!authName.trim() || !authShopName.trim())) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Details Required',
        message: 'Please enter your name and primary shop name.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    setIsAuthSubmitting(true);
    try {
      const data =
        authMode === 'login'
          ? await subscriptionApi.login({
              email: authEmail.trim(),
              password: authPassword,
              deviceIdentifier: getOrCreateWebDeviceId(),
            })
          : await subscriptionApi.register({
              name: authName.trim(),
              email: authEmail.trim(),
              password: authPassword,
              phone: authPhone.trim(),
              shopName: authShopName.trim(),
            });

      localStorage.setItem(LS_ACCESS_TOKEN_KEY, data.tokens.accessToken);
      localStorage.setItem(LS_REFRESH_TOKEN_KEY, data.tokens.refreshToken);
      localStorage.setItem(LS_CUSTOMER_INFO_KEY, JSON.stringify(data.user));
      setCustomerToken(data.tokens.accessToken);
      setCustomerInfo(data.user);
      setShowAuthModal(false);

      await loadSubscriptionData();

      if (pendingPlan) {
        setSelectedPlan(pendingPlan);
        setPendingPlan(null);
      }
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Authentication Error',
        message: err.message || 'Authentication failed',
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
      title: 'Sign Out Cloud Licensing?',
      message: 'Local IndexedDB sales, stock, and expenses remain 100% safe and editable in Free Plan mode.',
      confirmLabel: 'Sign Out',
      cancelLabel: 'Stay Signed In',
      onCancel: closeDialog,
      onConfirm: async () => {
        closeDialog();
        await subscriptionApi.logout();
        localStorage.removeItem(LS_ACCESS_TOKEN_KEY);
        localStorage.removeItem(LS_REFRESH_TOKEN_KEY);
        localStorage.removeItem(LS_CUSTOMER_INFO_KEY);
        localStorage.removeItem(LS_ACTIVE_SHOP_KEY);
        setCustomerToken(null);
        setCustomerInfo(null);
        setShops([]);
        setDevices([]);
        setPayments([]);
        onSignedOut?.();
      },
    });
  };

  // ── OTP Email Verification ──────────────────────────────────────────────────
  const handleRequestOtp = async () => {
    setOtpLoading(true);
    try {
      const res = await subscriptionApi.requestOtp();
      setDialog({
        visible: true,
        type: 'info',
        title: 'Verification Code Sent',
        message: res.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'OTP Error',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setOtpLoading(false);
    }
  };

  const handleConfirmOtp = async () => {
    if (!otpInput.trim()) return;
    setOtpLoading(true);
    try {
      await subscriptionApi.confirmOtp(otpInput.trim());
      setOtpInput('');
      await loadSubscriptionData();
      setDialog({
        visible: true,
        type: 'success',
        title: 'Email Verified',
        message: 'Your email is verified. You can now submit subscription payments for your shops.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Verification Failed',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setOtpLoading(false);
    }
  };

  // ── Multi-Shop Actions ──────────────────────────────────────────────────────
  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShopName.trim()) return;
    setCreatingShop(true);
    try {
      const created = await subscriptionApi.createShop({
        name: newShopName.trim(),
        address: { city: newShopCity.trim() },
      });
      setShowShopModal(false);
      setNewShopName('');
      setNewShopCity('');
      localStorage.setItem(LS_ACTIVE_SHOP_KEY, created.shop._id);
      setActiveShopId(created.shop._id);
      await loadSubscriptionData();
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Shop Creation Failed',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setCreatingShop(false);
    }
  };

  const handleSwitchShop = async (shopId: string) => {
    setActiveShopId(shopId);
    localStorage.setItem(LS_ACTIVE_SHOP_KEY, shopId);
    await loadShopDetails(shopId);
  };

  // ── Device Activation & Deactivation ────────────────────────────────────────
  const handleActivateCurrentDevice = async () => {
    if (!activeShopId) return;
    try {
      const res = await subscriptionApi.activateDevice({
        shopId: activeShopId,
        deviceIdentifier: getOrCreateWebDeviceId(),
        deviceName: `Web Browser (${navigator.platform || 'Desktop'})`,
        platform: 'web',
      });
      if (res.deviceCredential) {
        localStorage.setItem(LS_DEVICE_CRED_KEY, res.deviceCredential);
      }
      await loadShopDetails(activeShopId);
      setDialog({
        visible: true,
        type: 'success',
        title: 'Device Activated',
        message: `Registered under shop license (${res.activeCount}/${res.maxDevices} devices used).`,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Device Limit / Error',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    }
  };

  const handleDeactivateDevice = async (deviceId: string) => {
    try {
      await subscriptionApi.deactivateDevice(deviceId);
      await loadShopDetails(activeShopId);
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Deactivation Failed',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    }
  };

  // ── Plan Selection & Verified Payment Submission ────────────────────────────
  const handleSelectPlan = (plan: ApiPlan) => {
    const isPaid = plan.pricing.monthly > 0 || plan.pricing.yearly > 0;
    if (isPaid && !customerToken) {
      setPendingPlan(plan);
      setShowAuthModal(true);
      return;
    }
    if (isPaid && customerInfo?.verificationStatus !== 'verified') {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Email Verification Required',
        message: 'Please verify your email address using the OTP banner above before upgrading a paid subscription.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }
    setSelectedPlan(plan);
    setTxReference('');
    setProofNote('');
    setCouponCode('');
  };

  const handleSubmitPayment = async () => {
    if (!selectedPlan || !activeShopId) return;
    if (txReference.trim().length < 3) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Transaction Reference Required',
        message: 'Enter your UPI UTR or bank transfer reference number (minimum 3 characters).',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    setIsProcessing(true);
    try {
      const idempotencyKey = `web_${activeShopId}_${selectedPlan._id}_${Date.now()}`;
      const res = await subscriptionApi.submitManualPayment({
        shopId: activeShopId,
        planId: selectedPlan._id,
        billingInterval,
        transactionReference: txReference.trim(),
        method: paymentMethod,
        proofNote: proofNote.trim() || undefined,
        couponCode: couponCode.trim() || undefined,
        idempotencyKey,
      });

      setSelectedPlan(null);
      await loadShopDetails(activeShopId);

      setDialog({
        visible: true,
        type: 'success',
        title: 'Payment Submitted for Approval',
        message: `Receipt ${res.payment.receiptNumber} recorded.\n\nYour subscription status is now 'payment_submitted' and will activate as soon as an administrator verifies the payment.`,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Submission Failed',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const getBadgeStyle = () => {
    if (offlineStatus.status === 'active' || offlineStatus.status === 'free_tier') {
      return 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30';
    }
    if (offlineStatus.status === 'grace_period') {
      return 'bg-amber-500/10 text-amber-500 border-amber-500/30';
    }
    return 'bg-red-500/10 text-red-500 border-red-500/30';
  };

  return (
    <div className="space-y-5 pb-4 max-w-md mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <CreditCard size={20} className="text-orange-500" />
            <span>Subscription &amp; License</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Centralized Licensing • Local Offline Data Preserved
          </p>
        </div>
      </div>

      {/* Account Status */}
      <div className="card p-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`p-2 rounded-xl ${customerToken ? 'bg-emerald-500/10 text-emerald-500' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
            <User size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
              {customerToken && customerInfo ? customerInfo.name : 'Anonymous (Free Plan Mode)'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {customerToken && customerInfo ? customerInfo.email : 'No login needed for local shop operations'}
            </p>
          </div>
        </div>

        {customerToken ? (
          <button
            onClick={handleLogout}
            className="text-xs text-red-500 hover:bg-red-500/10 px-2.5 py-1.5 rounded-lg font-bold flex items-center gap-1 shrink-0"
          >
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
        ) : (
          <button
            onClick={() => {
              setAuthMode('login');
              setShowAuthModal(true);
            }}
            className="px-3 py-1.5 bg-orange-600 text-white rounded-xl text-xs font-bold shrink-0"
          >
            Sign In
          </button>
        )}
      </div>

      {/* Email Verification Banner (if signed in & unverified) */}
      {customerToken && customerInfo && customerInfo.verificationStatus !== 'verified' && (
        <div className="card p-3.5 border border-amber-500/40 bg-amber-500/5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <MailCheck size={16} />
              <span className="text-xs font-bold">Verify your email to unlock paid upgrades</span>
            </div>
            <button
              onClick={handleRequestOtp}
              disabled={otpLoading}
              className="px-2.5 py-1 bg-amber-600 text-white rounded-lg text-[11px] font-bold"
            >
              {otpLoading ? 'Sending...' : 'Send OTP'}
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={6}
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              placeholder="Enter 6-digit OTP"
              className="input text-xs py-1.5 flex-1 font-mono"
            />
            <button
              onClick={handleConfirmOtp}
              disabled={otpLoading || otpInput.trim().length !== 6}
              className="px-3 py-1.5 bg-emerald-600 disabled:opacity-50 text-white rounded-lg text-xs font-bold"
            >
              Verify
            </button>
          </div>
        </div>
      )}

      {/* Multi-Shop Selector */}
      {customerToken && (
        <div className="card p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Store size={14} className="text-orange-500" />
              <span>Your Shops ({shops.length})</span>
            </span>
            <button
              onClick={() => setShowShopModal(true)}
              className="text-[11px] font-bold text-orange-500 flex items-center gap-1"
            >
              <Plus size={13} />
              <span>Add Shop</span>
            </button>
          </div>

          {shops.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {shops.map(({ shop, subscription }) => (
                <button
                  key={shop._id}
                  onClick={() => handleSwitchShop(shop._id)}
                  className={`px-3 py-2 rounded-xl border text-left shrink-0 transition ${
                    activeShopId === shop._id
                      ? 'border-orange-500 bg-orange-500/10'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{shop.name}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {subscription?.planName || 'Free'} • {subscription?.status || 'active'}
                  </p>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">No shop registered yet. Add a shop to bind a license.</p>
          )}
        </div>
      )}

      {/* Signed Offline Entitlement & License Card */}
      <div className="card p-4 border-2 border-slate-200 dark:border-slate-700/80 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-orange-500/10 text-orange-500">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-slate-100">
                {entitlement?.planName || 'Free Plan (Offline Ready)'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {offlineStatus.message}
              </p>
            </div>
          </div>
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase shrink-0 ${getBadgeStyle()}`}>
            {offlineStatus.status.replace('_', ' ')}
          </span>
        </div>

        {entitlement && (
          <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 dark:bg-slate-900/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
            <div>
              <span className="text-slate-400 block">License Key</span>
              <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                {entitlement.licenseKey || entitlement.id.slice(0, 14)}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">RS256 Signature</span>
              <span className={`font-bold ${offlineStatus.signatureValid ? 'text-emerald-500' : 'text-red-500'}`}>
                {offlineStatus.signatureValid ? '✓ Verified Offline' : '✗ Invalid'}
              </span>
            </div>
          </div>
        )}

        {activeShopId && (
          <button
            onClick={() => loadShopDetails(activeShopId)}
            disabled={syncingEntitlement}
            className="w-full py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <RefreshCw size={13} className={syncingEntitlement ? 'animate-spin' : ''} />
            <span>{syncingEntitlement ? 'Refreshing License...' : 'Refresh License & Entitlement'}</span>
          </button>
        )}
      </div>

      {/* Plans Catalog */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Sparkles size={15} className="text-orange-500" />
            <span>Subscription Plans</span>
          </h3>
          <span className="text-[11px] text-slate-500">MongoDB Centralized Catalog</span>
        </div>

        <div className="space-y-3">
          {plans.map((plan) => {
            const isCurrent = entitlement?.planId === plan._id || (!entitlement && plan.slug === 'free');
            const isPaid = plan.pricing.monthly > 0 || plan.pricing.yearly > 0;

            return (
              <div
                key={plan._id}
                className={`card p-4 space-y-3 border-2 transition ${
                  isCurrent ? 'border-orange-500' : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="font-bold text-sm text-slate-900 dark:text-slate-100">{plan.name}</h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{plan.description}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Up to {plan.deviceLimit} device(s)</p>
                  </div>
                  <div className="text-right">
                    <span className="text-base font-black text-orange-500">
                      {isPaid ? `₹${plan.pricing.monthly}` : 'Free'}
                    </span>
                    {isPaid && <span className="text-[10px] text-slate-400 block">/month</span>}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                  {plan.features.slice(0, 6).map((feat) => (
                    <div key={feat} className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
                      <span className="capitalize">{feat.replace(/_/g, ' ')}</span>
                    </div>
                  ))}
                </div>

                <button
                  onClick={() => handleSelectPlan(plan)}
                  disabled={isCurrent}
                  className={`w-full py-2.5 rounded-xl font-bold text-xs transition ${
                    isCurrent
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-default'
                      : 'bg-orange-600 hover:bg-orange-500 text-white shadow-sm'
                  }`}
                >
                  {isCurrent ? 'Current Plan' : isPaid ? 'Select & Submit Payment' : 'Free Offline Plan'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Devices Section (when signed in + shop selected) */}
      {customerToken && activeShopId && (
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Smartphone size={14} className="text-blue-500" />
              <span>Activated Devices ({devices.filter((d) => d.status === 'active').length}/{entitlement?.maxDevices || 1})</span>
            </h3>
            <button
              onClick={handleActivateCurrentDevice}
              className="px-2.5 py-1 bg-blue-600 text-white rounded-lg text-[11px] font-bold"
            >
              Activate This Browser
            </button>
          </div>
          {devices.length === 0 ? (
            <p className="text-[11px] text-slate-500">No devices activated for this shop yet.</p>
          ) : (
            <div className="space-y-2">
              {devices.map((d) => (
                <div key={d._id || d.deviceIdentifier} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-900/50 text-xs">
                  <div>
                    <p className="font-bold text-slate-800 dark:text-slate-200">{d.deviceName}</p>
                    <p className="text-[10px] text-slate-400">{d.platform} • {d.status}</p>
                  </div>
                  {d.status === 'active' && d._id && (
                    <button
                      onClick={() => handleDeactivateDevice(d._id!)}
                      className="text-red-500 hover:bg-red-500/10 p-1.5 rounded-lg"
                      title="Deactivate Device"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Payment History Section */}
      {customerToken && payments.length > 0 && (
        <div className="card p-4 space-y-2.5">
          <h3 className="text-xs font-black text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Receipt size={14} className="text-emerald-500" />
            <span>Payment History</span>
          </h3>
          <div className="space-y-2">
            {payments.slice(0, 8).map((p) => (
              <div key={p._id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between">
                <div>
                  <p className="font-bold text-slate-900 dark:text-slate-100">{p.planName} (₹{p.amount})</p>
                  <p className="text-[10px] text-slate-400 font-mono">{p.receiptNumber} • Ref: {p.transactionReference}</p>
                  {p.rejectionReason && (
                    <p className="text-[10px] text-red-500 mt-0.5">Reason: {p.rejectionReason}</p>
                  )}
                </div>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800">
                  {p.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Auth Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Lock size={15} className="text-orange-500" />
                <span>{authMode === 'login' ? 'Sign In Account' : 'Create Owner & Shop'}</span>
              </h3>
              <button onClick={() => setShowAuthModal(false)} className="text-slate-400">
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl">
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className={`py-1.5 rounded-lg text-xs font-bold ${authMode === 'login' ? 'bg-orange-600 text-white' : 'text-slate-500'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('register')}
                className={`py-1.5 rounded-lg text-xs font-bold ${authMode === 'register' ? 'bg-orange-600 text-white' : 'text-slate-500'}`}
              >
                Register
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
              {authMode === 'register' && (
                <>
                  <input type="text" placeholder="Owner Full Name *" value={authName} onChange={(e) => setAuthName(e.target.value)} className="input text-xs" required />
                  <input type="text" placeholder="Primary Shop Name *" value={authShopName} onChange={(e) => setAuthShopName(e.target.value)} className="input text-xs" required />
                  <input type="tel" placeholder="Phone Number" value={authPhone} onChange={(e) => setAuthPhone(e.target.value)} className="input text-xs" />
                </>
              )}
              <input type="email" placeholder="Email Address *" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} className="input text-xs" required />
              <input type="password" placeholder="Password (min 8 chars) *" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} className="input text-xs" required />

              <button type="submit" disabled={isAuthSubmitting} className="w-full py-2.5 bg-orange-600 text-white rounded-xl font-bold flex items-center justify-center gap-2">
                {isAuthSubmitting && <Loader2 size={14} className="animate-spin" />}
                <span>{authMode === 'login' ? 'Sign In' : 'Create Account & Shop'}</span>
              </button>
            </form>

            <GoogleSignInButton
              shopName={authShopName}
              disabled={isAuthSubmitting}
              onError={(msg) =>
                setDialog({
                  visible: true,
                  type: 'error',
                  title: 'Google Sign-In Error',
                  message: msg,
                  confirmLabel: 'OK',
                  onConfirm: closeDialog,
                })
              }
              onSuccess={async (data) => {
                localStorage.setItem(LS_ACCESS_TOKEN_KEY, data.tokens.accessToken);
                localStorage.setItem(LS_REFRESH_TOKEN_KEY, data.tokens.refreshToken);
                localStorage.setItem(LS_CUSTOMER_INFO_KEY, JSON.stringify(data.user));
                setCustomerToken(data.tokens.accessToken);
                setCustomerInfo(data.user);
                setShowAuthModal(false);
                await loadSubscriptionData();
                if (pendingPlan) {
                  setSelectedPlan(pendingPlan);
                  setPendingPlan(null);
                }
              }}
            />
          </div>
        </div>
      )}

      {/* Add Shop Modal */}
      {showShopModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-sm">Register New Shop</h3>
              <button onClick={() => setShowShopModal(false)}><X size={18} /></button>
            </div>
            <form onSubmit={handleCreateShop} className="space-y-3 text-xs">
              <input type="text" placeholder="Shop Name *" value={newShopName} onChange={(e) => setNewShopName(e.target.value)} className="input text-xs" required />
              <input type="text" placeholder="City / Location" value={newShopCity} onChange={(e) => setNewShopCity(e.target.value)} className="input text-xs" />
              <button type="submit" disabled={creatingShop} className="w-full py-2.5 bg-orange-600 text-white rounded-xl font-bold">
                {creatingShop ? 'Creating...' : 'Create Shop'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Payment Submission Modal (Admin Verified Activation) */}
      {selectedPlan && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-sm">Submit Payment for {selectedPlan.name}</h3>
              <button onClick={() => setSelectedPlan(null)}><X size={18} /></button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBillingInterval('monthly')}
                  className={`py-2 px-3 rounded-xl font-bold border ${billingInterval === 'monthly' ? 'bg-orange-600 text-white border-orange-600' : 'border-slate-300 dark:border-slate-700'}`}
                >
                  Monthly (₹{selectedPlan.pricing.monthly})
                </button>
                <button
                  type="button"
                  onClick={() => setBillingInterval('yearly')}
                  className={`py-2 px-3 rounded-xl font-bold border ${billingInterval === 'yearly' ? 'bg-orange-600 text-white border-orange-600' : 'border-slate-300 dark:border-slate-700'}`}
                >
                  Yearly (₹{selectedPlan.pricing.yearly})
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(['upi_manual', 'manual_bank_transfer', 'cash'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`py-1.5 rounded-lg font-bold border ${paymentMethod === m ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'border-slate-300 dark:border-slate-700'}`}
                  >
                    {m === 'upi_manual' ? 'UPI' : m === 'manual_bank_transfer' ? 'Bank' : 'Cash'}
                  </button>
                ))}
              </div>

              <input type="text" placeholder="Transaction ID / UTR Number *" value={txReference} onChange={(e) => setTxReference(e.target.value)} className="input text-xs font-mono" />
              <input type="text" placeholder="Coupon Code (optional)" value={couponCode} onChange={(e) => setCouponCode(e.target.value)} className="input text-xs uppercase" />
              <textarea placeholder="Payment note (optional)" value={proofNote} onChange={(e) => setProofNote(e.target.value)} className="input text-xs" rows={2} />

              <div className="grid grid-cols-2 gap-2 pt-2">
                <button type="button" onClick={() => setSelectedPlan(null)} className="py-2 bg-slate-100 dark:bg-slate-700 rounded-xl font-bold">Cancel</button>
                <button type="button" onClick={handleSubmitPayment} disabled={isProcessing} className="py-2 bg-orange-600 text-white rounded-xl font-bold">
                  {isProcessing ? 'Submitting...' : 'Submit for Review'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <AppDialog
        visible={dialog.visible}
        type={dialog.type}
        title={dialog.title}
        message={dialog.message}
        confirmLabel={dialog.confirmLabel}
        cancelLabel={dialog.cancelLabel}
        onConfirm={dialog.onConfirm}
        onCancel={dialog.onCancel}
      />
    </div>
  );
}
