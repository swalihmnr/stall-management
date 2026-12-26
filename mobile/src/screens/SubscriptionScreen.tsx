import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { getSetting, setSetting } from '../database/settingsRepo';
import { getSubscriptionApiUrl } from '../services/apiConfig';
import { evaluateOfflineEntitlement } from '../../../shared/src/entitlements';
import { SignedEntitlement, ShopDeviceInfo } from '../../../shared/src/types';
import { AppDialog, DialogType } from '../components/AppDialog';
import { MobileGoogleButton } from '../components/MobileGoogleButton';
import {
  mobileSubscriptionApi,
  MobilePlan,
  MobileShopWithSub,
  SECURE_KEY_ACCESS_TOKEN,
  SECURE_KEY_REFRESH_TOKEN,
  SECURE_KEY_DEVICE_CRED,
  SECURE_KEY_PUBLIC_KEY,
  SETTING_KEY_ENTITLEMENT,
  SETTING_KEY_CUSTOMER_INFO,
  SETTING_KEY_ACTIVE_SHOP_ID,
  getOrCreateMobileDeviceId,
  getSecureItem,
  setSecureItem,
  deleteSecureItem,
} from '../services/subscriptionApi';

interface Props {
  onNavigateTab: (tab: string) => void;
  onSignedOut?: () => void;
}

const DEFAULT_FALLBACK_PLANS: MobilePlan[] = [
  {
    _id: 'free',
    slug: 'free',
    name: 'Free Plan',
    description: 'Essential offline chicken stall operations: daily sales, stock & basic reports.',
    pricing: { monthly: 0, yearly: 0, currency: 'INR' },
    trialDays: 0,
    deviceLimit: 1,
    features: ['basic_sales', 'basic_expenses', 'basic_stock', 'basic_reports', 'offline_storage'],
  },
  {
    _id: 'basic',
    slug: 'basic',
    name: 'Basic Plan',
    description: 'Single-shop upgrade with 30-day & custom date reports and email backups.',
    pricing: { monthly: 299, yearly: 2999, currency: 'INR' },
    trialDays: 14,
    deviceLimit: 2,
    features: ['basic_sales', 'basic_stock', 'date_filters_30d', 'date_filters_custom', 'scheduled_backups'],
  },
  {
    _id: 'advanced',
    slug: 'advanced',
    name: 'Advanced Plan',
    description: 'Multi-counter stalls with profit & payment breakdowns and multi-device licensing.',
    pricing: { monthly: 699, yearly: 6999, currency: 'INR' },
    trialDays: 14,
    deviceLimit: 5,
    features: ['basic_sales', 'date_filters_30d', 'reports_advanced', 'profit_loss_analytics', 'multi_device'],
  },
  {
    _id: 'premium',
    slug: 'premium',
    name: 'Premium Plan',
    description: 'Multi-branch poultry businesses with up to 15 counter devices & priority support.',
    pricing: { monthly: 1499, yearly: 14999, currency: 'INR' },
    trialDays: 14,
    deviceLimit: 15,
    features: ['all'],
  },
];

export function SubscriptionScreen({ onNavigateTab, onSignedOut }: Props) {
  const { colors, isDark } = useTheme();

  const [plans, setPlans] = useState<MobilePlan[]>([]);
  const [entitlement, setEntitlement] = useState<SignedEntitlement | null>(null);
  const [publicKeyPem, setPublicKeyPem] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [configuredUrl, setConfiguredUrl] = useState<string>('');

  // Customer Auth state (tokens stored in SecureStore)
  const [hasSession, setHasSession] = useState(false);
  const [customerInfo, setCustomerInfo] = useState<{
    id: string;
    name: string;
    email: string;
    verificationStatus?: string;
  } | null>(null);

  // Multi-shop & devices & payment history
  const [shops, setShops] = useState<MobileShopWithSub[]>([]);
  const [activeShopId, setActiveShopId] = useState<string>('');
  const [devices, setDevices] = useState<ShopDeviceInfo[]>([]);
  const [payments, setPayments] = useState<any[]>([]);

  // Auth modal
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authShopName, setAuthShopName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);

  // OTP state
  const [otpInput, setOtpInput] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);

  // Add Shop modal
  const [showShopModal, setShowShopModal] = useState(false);
  const [newShopName, setNewShopName] = useState('');
  const [newShopCity, setNewShopCity] = useState('');
  const [creatingShop, setCreatingShop] = useState(false);

  // Payment Submission modal
  const [selectedPlan, setSelectedPlan] = useState<MobilePlan | null>(null);
  const [pendingPlan, setPendingPlan] = useState<MobilePlan | null>(null);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [couponCode, setCouponCode] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [paymentStep, setPaymentStep] = useState<'plan_select' | 'payment_form'>('plan_select');
  const [transactionRef, setTransactionRef] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [paymentMethodChoice, setPaymentMethodChoice] = useState<
    'upi_manual' | 'manual_bank_transfer' | 'cash'
  >('upi_manual');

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
    try {
      const [entRes, devRes, payRes] = await Promise.all([
        mobileSubscriptionApi.getShopEntitlement(shopId),
        mobileSubscriptionApi.getShopDevices(shopId),
        mobileSubscriptionApi.getPaymentHistory(shopId),
      ]);
      if (entRes.publicKeyPem) {
        await setSecureItem(SECURE_KEY_PUBLIC_KEY, entRes.publicKeyPem);
        setPublicKeyPem(entRes.publicKeyPem);
      }
      if (entRes.entitlement) {
        await setSetting(SETTING_KEY_ENTITLEMENT, JSON.stringify(entRes.entitlement));
        setEntitlement(entRes.entitlement);
      }
      setDevices(devRes.devices || []);
      setPayments(payRes.payments || []);
    } catch {
      // Offline fallback preserved cleanly
    }
  }, []);

  const loadData = useCallback(async () => {
    setServerError(null);
    try {
      // 1. Load offline cached entitlement & public key
      const [rawEnt, storedPub, token, rawCust, storedShopId] = await Promise.all([
        getSetting(SETTING_KEY_ENTITLEMENT, ''),
        getSecureItem(SECURE_KEY_PUBLIC_KEY),
        getSecureItem(SECURE_KEY_ACCESS_TOKEN),
        getSetting(SETTING_KEY_CUSTOMER_INFO, ''),
        getSetting(SETTING_KEY_ACTIVE_SHOP_ID, ''),
      ]);

      if (storedPub) setPublicKeyPem(storedPub);
      if (rawEnt) {
        try {
          setEntitlement(JSON.parse(rawEnt));
        } catch {}
      }
      setHasSession(Boolean(token));
      if (rawCust) {
        try {
          setCustomerInfo(JSON.parse(rawCust));
        } catch {}
      }

      const subUrl = await getSubscriptionApiUrl();
      setConfiguredUrl(subUrl);

      // 2. Fetch live plans & RSA public key
      try {
        const [plansRes, keyRes] = await Promise.all([
          mobileSubscriptionApi.getPlans(),
          mobileSubscriptionApi.getPublicKey(),
        ]);
        setPlans(plansRes.plans || DEFAULT_FALLBACK_PLANS);
        if (keyRes.publicKeyPem) {
          await setSecureItem(SECURE_KEY_PUBLIC_KEY, keyRes.publicKeyPem);
          setPublicKeyPem(keyRes.publicKeyPem);
        }
        setServerError(null);
      } catch (e: any) {
        setServerError(e?.name === 'AbortError' ? 'timeout' : 'unreachable');
        setPlans(DEFAULT_FALLBACK_PLANS);
        return;
      }

      // 3. If logged in, refresh user, shops, entitlement, devices & payments
      if (token) {
        try {
          const [meRes, shopsRes] = await Promise.all([
            mobileSubscriptionApi.getMe(),
            mobileSubscriptionApi.getShops(),
          ]);
          if (meRes.user) {
            await setSetting(SETTING_KEY_CUSTOMER_INFO, JSON.stringify(meRes.user));
            setCustomerInfo(meRes.user);
          }
          const list = shopsRes.shops || [];
          setShops(list);
          const resolvedId =
            list.find((s) => s.shop._id === storedShopId)?.shop._id ||
            list[0]?.shop._id ||
            '';
          if (resolvedId) {
            setActiveShopId(resolvedId);
            await setSetting(SETTING_KEY_ACTIVE_SHOP_ID, resolvedId);
            await loadShopDetails(resolvedId);
          }
        } catch {
          // Offline or expired session
        }
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [loadShopDetails]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const offlineStatus = evaluateOfflineEntitlement(
    entitlement,
    Date.now(),
    publicKeyPem || undefined
  );

  // ── Authentication ──────────────────────────────────────────────────────────
  const handleAuthSubmit = async () => {
    if (!authEmail.trim() || !authPassword.trim()) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Credentials Required',
        message: 'Please enter email and password.',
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
      const deviceId = await getOrCreateMobileDeviceId();
      const data =
        authMode === 'login'
          ? await mobileSubscriptionApi.login({
              email: authEmail.trim(),
              password: authPassword,
              deviceIdentifier: deviceId,
            })
          : await mobileSubscriptionApi.register({
              name: authName.trim(),
              email: authEmail.trim(),
              password: authPassword,
              phone: authPhone.trim(),
              shopName: authShopName.trim(),
            });

      await Promise.all([
        setSecureItem(SECURE_KEY_ACCESS_TOKEN, data.tokens.accessToken),
        setSecureItem(SECURE_KEY_REFRESH_TOKEN, data.tokens.refreshToken),
        setSetting(SETTING_KEY_CUSTOMER_INFO, JSON.stringify(data.user)),
      ]);
      setHasSession(true);
      setCustomerInfo(data.user);
      setShowAuthModal(false);

      await loadData();

      if (pendingPlan) {
        setSelectedPlan(pendingPlan);
        setPaymentStep('plan_select');
        setPendingPlan(null);
      }
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Authentication Error',
        message: err.message || 'Could not authenticate.',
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
      message: 'Local SQLite sales, expenses, and stock remain 100% safe and active offline.',
      confirmLabel: 'Sign Out',
      cancelLabel: 'Stay Signed In',
      onCancel: closeDialog,
      onConfirm: async () => {
        closeDialog();
        await mobileSubscriptionApi.logout();
        await Promise.all([
          deleteSecureItem(SECURE_KEY_ACCESS_TOKEN),
          deleteSecureItem(SECURE_KEY_REFRESH_TOKEN),
          setSetting(SETTING_KEY_CUSTOMER_INFO, ''),
          setSetting(SETTING_KEY_ACTIVE_SHOP_ID, ''),
        ]);
        setHasSession(false);
        setCustomerInfo(null);
        setShops([]);
        setDevices([]);
        setPayments([]);
        onSignedOut?.();
      },
    });
  };

  // ── OTP Verification ────────────────────────────────────────────────────────
  const handleRequestOtp = async () => {
    setOtpLoading(true);
    try {
      const res = await mobileSubscriptionApi.requestOtp();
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
      await mobileSubscriptionApi.confirmOtp(otpInput.trim());
      setOtpInput('');
      await loadData();
      setDialog({
        visible: true,
        type: 'success',
        title: 'Email Verified',
        message: 'Email verified! You can now upgrade your shop plan.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'OTP Failed',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setOtpLoading(false);
    }
  };

  // ── Shops & Devices ─────────────────────────────────────────────────────────
  const handleCreateShop = async () => {
    if (!newShopName.trim()) return;
    setCreatingShop(true);
    try {
      const created = await mobileSubscriptionApi.createShop({
        name: newShopName.trim(),
        address: { city: newShopCity.trim() },
      });
      setShowShopModal(false);
      setNewShopName('');
      setNewShopCity('');
      await setSetting(SETTING_KEY_ACTIVE_SHOP_ID, created.shop._id);
      await loadData();
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Failed to Create Shop',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setCreatingShop(false);
    }
  };

  const handleActivateThisDevice = async () => {
    if (!activeShopId) return;
    try {
      const deviceIdentifier = await getOrCreateMobileDeviceId();
      const res = await mobileSubscriptionApi.activateDevice({
        shopId: activeShopId,
        deviceIdentifier,
        deviceName: `${Platform.OS === 'android' ? 'Android' : 'iOS'} Counter`,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      });
      if (res.deviceCredential) {
        await setSecureItem(SECURE_KEY_DEVICE_CRED, res.deviceCredential);
      }
      await loadShopDetails(activeShopId);
      setDialog({
        visible: true,
        type: 'success',
        title: 'Device Activated',
        message: `Stored credential securely (${res.activeCount}/${res.maxDevices} devices).`,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Activation Failed',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    }
  };

  const handleDeactivateDevice = async (deviceId: string) => {
    try {
      await mobileSubscriptionApi.deactivateDevice(deviceId);
      await loadShopDetails(activeShopId);
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Error',
        message: err.message,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    }
  };

  // ── Plan & Payment Submission ───────────────────────────────────────────────
  const handleSelectPlan = (plan: MobilePlan) => {
    const isPaid = plan.pricing.monthly > 0 || plan.pricing.yearly > 0;
    if (isPaid && !hasSession) {
      setPendingPlan(plan);
      setShowAuthModal(true);
      return;
    }
    if (isPaid && customerInfo?.verificationStatus !== 'verified') {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Email Verification Required',
        message: 'Verify your email with the 6-digit OTP banner above before upgrading a paid plan.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }
    setSelectedPlan(plan);
    setPaymentStep('plan_select');
    setCouponCode('');
    setTransactionRef('');
    setProofNote('');
  };

  const handleSubmitPayment = async () => {
    if (!selectedPlan || !activeShopId) return;
    if (transactionRef.trim().length < 3) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Reference Required',
        message: 'Enter your UPI UTR or bank reference number (min 3 characters).',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    setIsProcessing(true);
    try {
      const res = await mobileSubscriptionApi.submitManualPayment({
        shopId: activeShopId,
        planId: selectedPlan._id,
        billingInterval,
        transactionReference: transactionRef.trim(),
        method: paymentMethodChoice,
        proofNote: proofNote.trim() || undefined,
        couponCode: couponCode.trim() || undefined,
        idempotencyKey: `mob_${activeShopId}_${selectedPlan._id}_${Date.now()}`,
      });
      setSelectedPlan(null);
      setPaymentStep('plan_select');
      await loadShopDetails(activeShopId);

      setDialog({
        visible: true,
        type: 'success',
        title: 'Payment Submitted ✓',
        message: `Receipt: ${res.payment.receiptNumber}\n\nAdmin will review and activate your ${selectedPlan.name} subscription shortly.`,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Submission Failed',
        message: err.message || 'Could not submit payment.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const getStatusColor = () => {
    if (offlineStatus.status === 'active' || offlineStatus.status === 'free_tier') return '#10b981';
    if (offlineStatus.status === 'grace_period') return '#f59e0b';
    return '#ef4444';
  };

  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.text }]}>Loading License Details...</Text>
      </View>
    );
  }

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.background }]} contentContainerStyle={styles.content}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => onNavigateTab('settings')} style={[styles.backBtn, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Subscription &amp; License</Text>
          <Text style={[styles.headerSubtitle, { color: colors.textMuted }]}>MongoDB Centralized Licensing • Offline Ready</Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            setRefreshing(true);
            loadData();
          }}
          style={[styles.refreshBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <MaterialCommunityIcons name="refresh" size={20} color={refreshing ? colors.primary : colors.text} />
        </TouchableOpacity>
      </View>

      {/* Account Bar */}
      <View style={[styles.accountBar, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <MaterialCommunityIcons name={hasSession ? 'account-check' : 'account-outline'} size={20} color={hasSession ? '#10b981' : colors.textMuted} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.accountLabel, { color: colors.text }]}>
              {hasSession && customerInfo ? customerInfo.name : 'Anonymous (Free Plan Mode)'}
            </Text>
            <Text style={[styles.accountSub, { color: colors.textMuted }]}>
              {hasSession && customerInfo ? customerInfo.email : 'No login needed for daily local operations'}
            </Text>
          </View>
        </View>

        {hasSession ? (
          <TouchableOpacity onPress={handleLogout} style={styles.authActionBtn}>
            <Text style={[styles.authActionText, { color: colors.danger }]}>Sign Out</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => {
              setAuthMode('login');
              setShowAuthModal(true);
            }}
            style={[styles.authActionBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.authActionText, { color: '#ffffff', fontWeight: '700' }]}>Sign In</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Email Verification Banner */}
      {hasSession && customerInfo && customerInfo.verificationStatus !== 'verified' && (
        <View style={[styles.card, { backgroundColor: isDark ? '#2e2107' : '#fffbeb', borderColor: '#f59e0b', borderWidth: 1, padding: 14, marginBottom: 14 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Text style={{ color: '#f59e0b', fontWeight: '700', fontSize: 12 }}>Verify Email to Unlock Paid Plans</Text>
            <TouchableOpacity onPress={handleRequestOtp} disabled={otpLoading} style={{ backgroundColor: '#d97706', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 }}>
              <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{otpLoading ? 'Sending...' : 'Send OTP'}</Text>
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              style={[styles.authInput, { flex: 1, marginBottom: 0, backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
              placeholder="6-digit OTP"
              placeholderTextColor={colors.textSubtle}
              keyboardType="number-pad"
              maxLength={6}
              value={otpInput}
              onChangeText={setOtpInput}
            />
            <TouchableOpacity onPress={handleConfirmOtp} disabled={otpLoading} style={{ backgroundColor: '#10b981', paddingHorizontal: 14, justifyContent: 'center', borderRadius: 10 }}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Verify</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Multi-Shop Selector */}
      {hasSession && (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, padding: 14, marginBottom: 14 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>Your Shops ({shops.length})</Text>
            <TouchableOpacity onPress={() => setShowShopModal(true)}>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>+ Add Shop</Text>
            </TouchableOpacity>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {shops.map(({ shop, subscription }) => (
              <TouchableOpacity
                key={shop._id}
                onPress={async () => {
                  setActiveShopId(shop._id);
                  await setSetting(SETTING_KEY_ACTIVE_SHOP_ID, shop._id);
                  await loadShopDetails(shop._id);
                }}
                style={{
                  padding: 10,
                  borderRadius: 12,
                  borderWidth: 1.5,
                  borderColor: activeShopId === shop._id ? colors.primary : colors.border,
                  backgroundColor: colors.cardElevated,
                }}
              >
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{shop.name}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 10 }}>{subscription?.planName || 'Free Plan'}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Entitlement Card */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: getStatusColor(), borderWidth: 1.5 }]}>
        <View style={styles.entitlementHeader}>
          <View style={[styles.planIconBg, { backgroundColor: isDark ? '#431407' : '#fff7ed' }]}>
            <MaterialCommunityIcons name="shield-check" size={24} color={colors.primary} />
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={[styles.planNameText, { color: colors.text }]}>{entitlement?.planName || 'Free Plan (Active)'}</Text>
            <Text style={[styles.statusMessage, { color: colors.textMuted }]}>{offlineStatus.message}</Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: `${getStatusColor()}20`, borderColor: getStatusColor() }]}>
            <Text style={[styles.statusBadgeText, { color: getStatusColor() }]}>
              {offlineStatus.status.toUpperCase().replace('_', ' ')}
            </Text>
          </View>
        </View>

        {entitlement && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10, paddingHorizontal: 4 }}>
            <Text style={{ color: colors.textMuted, fontSize: 10 }}>Key: {entitlement.licenseKey || entitlement.id.slice(0, 12)}</Text>
            <Text style={{ color: offlineStatus.signatureValid ? '#10b981' : '#ef4444', fontSize: 10, fontWeight: '700' }}>
              {offlineStatus.signatureValid ? '✓ RS256 Verified Offline' : '✗ Unverified Signature'}
            </Text>
          </View>
        )}

        <View style={[styles.safetyBox, { backgroundColor: isDark ? '#141d26' : '#f0fdf4', borderColor: isDark ? '#1e3a5f' : '#bbf7d0' }]}>
          <Text style={[styles.safetyDesc, { color: isDark ? '#94a3b8' : '#334155' }]}>
            All sales, expenses, and inventory data remain stored locally in SQLite and are never locked or uploaded to the licensing database.
          </Text>
        </View>
      </View>

      {/* Plans Section */}
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Available Plans</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>Free, Basic, Advanced &amp; Premium Licensing</Text>
      </View>

      {serverError && (
        <View style={[styles.errorCard, { backgroundColor: isDark ? '#261214' : '#fff1f2', borderColor: isDark ? '#5c1d24' : '#fecdd3' }]}>
          <Text style={[styles.errorTitle, { color: isDark ? '#fda4af' : '#be123c' }]}>Unable to Connect to Licensing Server</Text>
          <Text style={[styles.errorDesc, { color: isDark ? '#f43f5e' : '#e11d48' }]}>{configuredUrl}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <TouchableOpacity style={[styles.retryBtn, { backgroundColor: colors.cardElevated, borderColor: colors.border, flex: 1 }]} onPress={() => loadData()}>
              <Text style={[styles.retryBtnText, { color: colors.text }]}>Retry</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.retryBtn, { backgroundColor: colors.primary, borderColor: colors.primary, flex: 1 }]} onPress={() => onNavigateTab('settings')}>
              <Text style={[styles.retryBtnText, { color: '#ffffff' }]}>Settings</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {plans.map((plan) => {
        const isCurrent = entitlement?.planId === plan._id || (!entitlement && plan.slug === 'free');
        const isPaid = plan.pricing.monthly > 0 || plan.pricing.yearly > 0;
        return (
          <View key={plan._id} style={[styles.planCard, { backgroundColor: colors.card, borderColor: isCurrent ? colors.primary : colors.border, borderWidth: isCurrent ? 2 : 1 }]}>
            <View style={styles.planCardHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.planCardTitle, { color: colors.text }]}>{plan.name}</Text>
                <Text style={[styles.planCardDesc, { color: colors.textMuted }]}>{plan.description}</Text>
                <Text style={{ color: colors.textSubtle, fontSize: 10, marginTop: 2 }}>Up to {plan.deviceLimit} device(s)</Text>
              </View>
              <View style={styles.priceContainer}>
                <Text style={[styles.priceAmount, { color: colors.primary }]}>{isPaid ? `₹${plan.pricing.monthly}` : 'Free'}</Text>
                {isPaid && <Text style={[styles.priceInterval, { color: colors.textMuted }]}>/mo</Text>}
              </View>
            </View>

            <View style={styles.featuresList}>
              {plan.features.slice(0, 6).map((feat) => (
                <View key={feat} style={styles.featureItem}>
                  <MaterialCommunityIcons name="check" size={14} color="#10b981" />
                  <Text style={[styles.featureText, { color: colors.text }]}>{feat.replace(/_/g, ' ')}</Text>
                </View>
              ))}
            </View>

            <TouchableOpacity
              style={[styles.selectPlanBtn, { backgroundColor: isCurrent ? colors.cardElevated : colors.primary, borderColor: isCurrent ? colors.border : colors.primary }]}
              onPress={() => handleSelectPlan(plan)}
              disabled={isCurrent}
            >
              <Text style={[styles.selectPlanBtnText, { color: isCurrent ? colors.textMuted : '#ffffff' }]}>
                {isCurrent ? 'Current Plan' : isPaid ? 'Upgrade & Submit Payment' : 'Free Offline Plan'}
              </Text>
            </TouchableOpacity>
          </View>
        );
      })}

      {/* Devices Management */}
      {hasSession && Boolean(activeShopId) && (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, padding: 14 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>
              Devices ({devices.filter((d) => d.status === 'active').length}/{entitlement?.maxDevices || 1})
            </Text>
            <TouchableOpacity onPress={handleActivateThisDevice} style={{ backgroundColor: colors.primary, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
              <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Activate This Phone</Text>
            </TouchableOpacity>
          </View>
          {devices.map((d) => (
            <View key={d._id || d.deviceIdentifier} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 }}>
              <View>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{d.deviceName}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 10 }}>{d.platform} • {d.status}</Text>
              </View>
              {d.status === 'active' && d._id && (
                <TouchableOpacity onPress={() => handleDeactivateDevice(d._id!)}>
                  <Text style={{ color: colors.danger, fontSize: 11, fontWeight: '700' }}>Deactivate</Text>
                </TouchableOpacity>
              )}
            </View>
          ))}
        </View>
      )}

      {/* Payment History */}
      {hasSession && payments.length > 0 && (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, padding: 14 }]}>
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13, marginBottom: 8 }}>Payment History</Text>
          {payments.slice(0, 6).map((p) => (
            <View key={p._id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{p.planName} — ₹{p.amount} ({p.status})</Text>
              <Text style={{ color: colors.textMuted, fontSize: 10 }}>{p.receiptNumber} • Ref: {p.transactionReference}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Auth Modal */}
      <Modal visible={showAuthModal} transparent animationType="slide" onRequestClose={() => setShowAuthModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>{authMode === 'login' ? 'Sign In' : 'Register Owner & Shop'}</Text>
              <TouchableOpacity onPress={() => setShowAuthModal(false)}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <View style={styles.authToggleRow}>
              <TouchableOpacity style={[styles.authToggleBtn, authMode === 'login' && { backgroundColor: colors.primary }]} onPress={() => setAuthMode('login')}>
                <Text style={{ color: authMode === 'login' ? '#fff' : colors.text, fontWeight: '700', fontSize: 12 }}>Sign In</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.authToggleBtn, authMode === 'register' && { backgroundColor: colors.primary }]} onPress={() => setAuthMode('register')}>
                <Text style={{ color: authMode === 'register' ? '#fff' : colors.text, fontWeight: '700', fontSize: 12 }}>Register</Text>
              </TouchableOpacity>
            </View>
            {authMode === 'register' && (
              <>
                <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="Owner Name *" placeholderTextColor={colors.textSubtle} value={authName} onChangeText={setAuthName} />
                <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="Primary Shop Name *" placeholderTextColor={colors.textSubtle} value={authShopName} onChangeText={setAuthShopName} />
                <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="Phone (optional)" placeholderTextColor={colors.textSubtle} keyboardType="phone-pad" value={authPhone} onChangeText={setAuthPhone} />
              </>
            )}
            <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="Email *" placeholderTextColor={colors.textSubtle} keyboardType="email-address" autoCapitalize="none" value={authEmail} onChangeText={setAuthEmail} />
            <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="Password (min 8 chars) *" placeholderTextColor={colors.textSubtle} secureTextEntry value={authPassword} onChangeText={setAuthPassword} />
            <TouchableOpacity style={[styles.submitAuthBtn, { backgroundColor: colors.primary }]} onPress={handleAuthSubmit} disabled={isAuthSubmitting}>
              {isAuthSubmitting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.submitAuthBtnText}>{authMode === 'login' ? 'Sign In' : 'Create Account & Shop'}</Text>}
            </TouchableOpacity>
            <MobileGoogleButton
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
                await Promise.all([
                  setSecureItem(SECURE_KEY_ACCESS_TOKEN, data.tokens.accessToken),
                  setSecureItem(SECURE_KEY_REFRESH_TOKEN, data.tokens.refreshToken),
                  setSetting(SETTING_KEY_CUSTOMER_INFO, JSON.stringify(data.user)),
                ]);
                setHasSession(true);
                setCustomerInfo(data.user);
                setShowAuthModal(false);
                await loadData();
                if (pendingPlan) {
                  setSelectedPlan(pendingPlan);
                  setPaymentStep('plan_select');
                  setPendingPlan(null);
                }
              }}
            />
          </View>
        </View>
      </Modal>

      {/* Add Shop Modal */}
      <Modal visible={showShopModal} transparent animationType="slide" onRequestClose={() => setShowShopModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Register New Shop</Text>
              <TouchableOpacity onPress={() => setShowShopModal(false)}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="Shop Name *" placeholderTextColor={colors.textSubtle} value={newShopName} onChangeText={setNewShopName} />
            <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="City" placeholderTextColor={colors.textSubtle} value={newShopCity} onChangeText={setNewShopCity} />
            <TouchableOpacity style={[styles.submitAuthBtn, { backgroundColor: colors.primary }]} onPress={handleCreateShop} disabled={creatingShop}>
              <Text style={styles.submitAuthBtnText}>{creatingShop ? 'Creating...' : 'Create Shop'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Payment Modal */}
      <Modal visible={Boolean(selectedPlan)} transparent animationType="slide" onRequestClose={() => setSelectedPlan(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>{paymentStep === 'plan_select' ? 'Confirm Plan' : 'Submit Payment'}</Text>
              <TouchableOpacity onPress={() => setSelectedPlan(null)}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            {selectedPlan && paymentStep === 'plan_select' && (
              <>
                <View style={styles.intervalRow}>
                  <TouchableOpacity style={[styles.intervalBtn, { backgroundColor: billingInterval === 'monthly' ? colors.primary : colors.cardElevated, borderColor: colors.border }]} onPress={() => setBillingInterval('monthly')}>
                    <Text style={[styles.intervalText, { color: billingInterval === 'monthly' ? '#fff' : colors.text }]}>Monthly (₹{selectedPlan.pricing.monthly})</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.intervalBtn, { backgroundColor: billingInterval === 'yearly' ? colors.primary : colors.cardElevated, borderColor: colors.border }]} onPress={() => setBillingInterval('yearly')}>
                    <Text style={[styles.intervalText, { color: billingInterval === 'yearly' ? '#fff' : colors.text }]}>Yearly (₹{selectedPlan.pricing.yearly})</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.modalActions}>
                  <TouchableOpacity style={[styles.modalCancelBtn, { backgroundColor: colors.cardElevated, borderColor: colors.border }]} onPress={() => setSelectedPlan(null)}>
                    <Text style={[styles.modalCancelText, { color: colors.text }]}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.modalConfirmBtn, { backgroundColor: colors.primary }]} onPress={() => setPaymentStep('payment_form')}>
                    <Text style={styles.modalConfirmText}>Enter Payment Proof →</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
            {selectedPlan && paymentStep === 'payment_form' && (
              <>
                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
                  {(['upi_manual', 'manual_bank_transfer', 'cash'] as const).map((m) => (
                    <TouchableOpacity key={m} style={[styles.intervalBtn, { backgroundColor: paymentMethodChoice === m ? colors.primary : colors.cardElevated, borderColor: colors.border }]} onPress={() => setPaymentMethodChoice(m)}>
                      <Text style={{ color: paymentMethodChoice === m ? '#fff' : colors.text, fontSize: 11, fontWeight: '700' }}>
                        {m === 'upi_manual' ? 'UPI' : m === 'manual_bank_transfer' ? 'Bank' : 'Cash'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="Transaction ID / UTR *" placeholderTextColor={colors.textSubtle} value={transactionRef} onChangeText={setTransactionRef} />
                <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="Coupon Code (optional)" placeholderTextColor={colors.textSubtle} value={couponCode} onChangeText={setCouponCode} autoCapitalize="characters" />
                <TextInput style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]} placeholder="Note (optional)" placeholderTextColor={colors.textSubtle} value={proofNote} onChangeText={setProofNote} />
                <View style={styles.modalActions}>
                  <TouchableOpacity style={[styles.modalCancelBtn, { backgroundColor: colors.cardElevated, borderColor: colors.border }]} onPress={() => setPaymentStep('plan_select')}>
                    <Text style={[styles.modalCancelText, { color: colors.text }]}>← Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.modalConfirmBtn, { backgroundColor: colors.primary }]} onPress={handleSubmitPayment} disabled={isProcessing}>
                    {isProcessing ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmText}>Submit</Text>}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <AppDialog visible={dialog.visible} type={dialog.type} title={dialog.title} message={dialog.message} confirmLabel={dialog.confirmLabel} cancelLabel={dialog.cancelLabel} onConfirm={dialog.onConfirm} onCancel={dialog.onCancel} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  loadingText: { marginTop: 12, fontSize: 13, fontWeight: '600' },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 16, gap: 12 },
  backBtn: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  headerSubtitle: { fontSize: 11, marginTop: 1 },
  refreshBtn: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  accountBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: 14, borderWidth: 1, marginBottom: 14 },
  accountLabel: { fontSize: 13, fontWeight: '700' },
  accountSub: { fontSize: 10, marginTop: 1 },
  authActionBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  authActionText: { fontSize: 11, fontWeight: '600' },
  card: { borderRadius: 20, padding: 18, marginBottom: 20 },
  entitlementHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  planIconBg: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  planNameText: { fontSize: 16, fontWeight: '800' },
  statusMessage: { fontSize: 11, marginTop: 2 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1 },
  statusBadgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  safetyBox: { padding: 12, borderRadius: 12, borderWidth: 1 },
  safetyDesc: { fontSize: 11, lineHeight: 16 },
  sectionHeader: { marginBottom: 12 },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
  sectionSubtitle: { fontSize: 11, marginTop: 2 },
  errorCard: { padding: 20, borderRadius: 16, borderWidth: 1, alignItems: 'center', marginBottom: 14 },
  errorTitle: { fontSize: 14, fontWeight: '700' },
  errorDesc: { fontSize: 11, marginTop: 2, textAlign: 'center' },
  retryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 12, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  retryBtnText: { fontSize: 11, fontWeight: '700' },
  planCard: { borderRadius: 16, padding: 16, marginBottom: 12 },
  planCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  planCardTitle: { fontSize: 15, fontWeight: 'bold' },
  planCardDesc: { fontSize: 11, marginTop: 2, maxWidth: 200 },
  priceContainer: { flexDirection: 'row', alignItems: 'baseline' },
  priceAmount: { fontSize: 18, fontWeight: '900' },
  priceInterval: { fontSize: 10, marginLeft: 2 },
  featuresList: { marginVertical: 10 },
  featureItem: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  featureText: { fontSize: 11, marginLeft: 6, textTransform: 'capitalize' },
  selectPlanBtn: { borderRadius: 12, paddingVertical: 10, alignItems: 'center', borderWidth: 1, marginTop: 4 },
  selectPlanBtnText: { fontSize: 12, fontWeight: 'bold' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContent: { width: '100%', borderRadius: 20, padding: 20, borderWidth: 1 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 16, fontWeight: 'bold' },
  authToggleRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  authToggleBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 10 },
  authInput: { height: 42, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 13, marginBottom: 10 },
  submitAuthBtn: { height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginTop: 6 },
  submitAuthBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  intervalRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  intervalBtn: { flex: 1, paddingVertical: 10, borderRadius: 12, borderWidth: 1, alignItems: 'center' },
  intervalText: { fontSize: 11, fontWeight: 'bold' },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 20 },
  modalCancelBtn: { flex: 1, height: 42, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  modalCancelText: { fontSize: 12, fontWeight: '600' },
  modalConfirmBtn: { flex: 1, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  modalConfirmText: { color: '#ffffff', fontSize: 12, fontWeight: 'bold' },
});
