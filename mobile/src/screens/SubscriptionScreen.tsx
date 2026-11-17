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
import { getResolvedApiUrl } from '../services/apiConfig';
import { evaluateOfflineEntitlement } from '../../../shared/src/entitlements';
import { SaaSPlan, SignedEntitlement } from '../../../shared/src/types';
import { AppDialog, DialogType } from '../components/AppDialog';

interface Props {
  onNavigateTab: (tab: string) => void;
}

const SETTING_KEY_ENTITLEMENT = 'saas_cached_entitlement';
const SETTING_KEY_CUSTOMER_TOKEN = 'customer_auth_token';
const SETTING_KEY_CUSTOMER_INFO = 'customer_account_info';
const SETTING_KEY_DEVICE_ID = 'saas_device_id';

const DEFAULT_FALLBACK_PLANS: SaaSPlan[] = [
  {
    id: 'plan_trial',
    name: 'Free Trial',
    slug: 'free-trial',
    description: 'Full feature trial for 14 days. Ideal for new chicken stall owners.',
    monthlyPrice: 0,
    yearlyPrice: 0,
    trialDays: 14,
    billingInterval: 'free_trial',
    maxDevices: 1,
    features: ['sales_counter', 'stock_management', 'expenses', 'daily_briefing', 'reports_basic'],
    entitlements: { maxDailySales: 500, scheduledEmailBackup: false },
    displayOrder: 1,
    isActive: true,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'plan_starter',
    name: 'Starter Stall',
    slug: 'starter-stall',
    description: 'For standalone single-counter stalls wanting fast local sales & inventory tracking.',
    monthlyPrice: 299,
    yearlyPrice: 2999,
    trialDays: 0,
    billingInterval: 'monthly',
    maxDevices: 1,
    features: ['sales_counter', 'stock_management', 'expenses', 'daily_briefing', 'reports_basic', 'scheduled_backups'],
    entitlements: { maxDailySales: 1000, scheduledEmailBackup: true },
    displayOrder: 2,
    isActive: true,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'plan_pro',
    name: 'Professional Stall',
    slug: 'professional-stall',
    description: 'High-volume stalls with multi-counter devices, advanced profit analysis and email archives.',
    monthlyPrice: 699,
    yearlyPrice: 6999,
    trialDays: 0,
    billingInterval: 'monthly',
    maxDevices: 3,
    features: ['sales_counter', 'stock_management', 'expenses', 'daily_briefing', 'reports_advanced', 'scheduled_backups', 'multi_device'],
    entitlements: { maxDailySales: 5000, scheduledEmailBackup: true, multiDeviceSync: true },
    displayOrder: 3,
    isActive: true,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function SubscriptionScreen({ onNavigateTab }: Props) {
  const { colors, isDark } = useTheme();

  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [entitlement, setEntitlement] = useState<SignedEntitlement | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [configuredUrl, setConfiguredUrl] = useState<string>('');

  // Customer Account Auth state
  const [customerToken, setCustomerToken] = useState<string | null>(null);
  const [customerInfo, setCustomerInfo] = useState<{
    id: string;
    name: string;
    email: string;
    businessName: string;
  } | null>(null);

  // Auth modal state (Sign in / Register)
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authBusinessName, setAuthBusinessName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);

  // Checkout modal
  const [selectedPlan, setSelectedPlan] = useState<SaaSPlan | null>(null);
  const [pendingPlan, setPendingPlan] = useState<SaaSPlan | null>(null);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [couponCode, setCouponCode] = useState('');
  const [couponFeedback, setCouponFeedback] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // Payment submission state (admin-review flow)
  const [paymentStep, setPaymentStep] = useState<'plan_select' | 'payment_form' | 'submitted'>('plan_select');
  const [transactionRef, setTransactionRef] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [paymentMethodChoice, setPaymentMethodChoice] = useState<'upi_manual' | 'manual_bank_transfer' | 'cash'>('upi_manual');
  const [lastPaymentStatus, setLastPaymentStatus] = useState<string | null>(null);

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

  const getOrCreateDeviceId = async (): Promise<string> => {
    let id = await getSetting(SETTING_KEY_DEVICE_ID, '');
    if (!id) {
      id = `device_${Platform.OS}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      await setSetting(SETTING_KEY_DEVICE_ID, id);
    }
    return id;
  };

  const loadData = useCallback(async () => {
    setServerError(null);
    try {
      // 1. Load cached entitlement from SQLite
      const raw = await getSetting(SETTING_KEY_ENTITLEMENT, '');
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          setEntitlement(parsed);
        } catch {}
      }

      // 2. Load customer account session
      const token = await getSetting(SETTING_KEY_CUSTOMER_TOKEN, '');
      setCustomerToken(token || null);

      const rawCust = await getSetting(SETTING_KEY_CUSTOMER_INFO, '');
      if (rawCust) {
        try {
          setCustomerInfo(JSON.parse(rawCust));
        } catch {}
      }

      // 3. Fetch live plans from server
      const apiUrl = await getResolvedApiUrl();
      setConfiguredUrl(apiUrl);

      if (!apiUrl) {
        setServerError('no_url');
        setPlans([]);
        return;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`${apiUrl}/api/saas/customer/plans`, {
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (res.ok) {
          const data = await res.json();
          setPlans(data.plans || DEFAULT_FALLBACK_PLANS);
          setServerError(null);
        } else {
          setServerError(`server_error_${res.status}`);
          setPlans(DEFAULT_FALLBACK_PLANS);
        }
      } catch (e: any) {
        clearTimeout(timeout);
        const isTimeout = e?.name === 'AbortError';
        setServerError(isTimeout ? 'timeout' : 'unreachable');
        setPlans(DEFAULT_FALLBACK_PLANS);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const offlineStatus = evaluateOfflineEntitlement(entitlement);

  // ── Authentication Handlers ────────────────────────────────────────────────

  const handleAuthSubmit = async () => {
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
        ? `${configuredUrl}/api/saas/customer/login`
        : `${configuredUrl}/api/saas/customer/register`;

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

      // Save token and info
      await setSetting(SETTING_KEY_CUSTOMER_TOKEN, data.token);
      await setSetting(SETTING_KEY_CUSTOMER_INFO, JSON.stringify(data.customer));
      setCustomerToken(data.token);
      setCustomerInfo(data.customer);

      // Register device on backend
      try {
        const deviceId = await getOrCreateDeviceId();
        await fetch(`${configuredUrl}/api/saas/customer/devices/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${data.token}`,
          },
          body: JSON.stringify({
            deviceId,
            deviceName: `${data.customer.businessName} (Android Phone)`,
            platform: 'android',
          }),
        });
      } catch (devErr) {
        console.warn('Device registration deferred:', devErr);
      }

      // Refresh entitlement from backend in case the user has an existing active subscription
      try {
        const entRes = await fetch(`${configuredUrl}/api/saas/customer/entitlement`, {
          headers: { Authorization: `Bearer ${data.token}` },
        });
        if (entRes.ok) {
          const entData = await entRes.json();
          if (entData.entitlement) {
            await setSetting(SETTING_KEY_ENTITLEMENT, JSON.stringify(entData.entitlement));
            setEntitlement(entData.entitlement);
          }
        }
      } catch (entErr) {
        console.warn('Entitlement fetch deferred:', entErr);
      }

      setShowAuthModal(false);

      // If user was attempting to select a plan, continue directly to checkout
      if (pendingPlan) {
        setSelectedPlan(pendingPlan);
        setPendingPlan(null);
      } else {
        setDialog({
          visible: true,
          type: 'success',
          title: 'Account Connected',
          message: `Logged in as ${data.customer.email}. Your local stall records are safely linked.`,
          confirmLabel: 'OK',
          onConfirm: closeDialog,
        });
      }
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Authentication Failed',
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
      message: 'Signing out disconnects your cloud account from this device. All local sales, expenses, and inventory data remain 100% intact on your phone.',
      confirmLabel: 'Sign Out',
      cancelLabel: 'Stay Signed In',
      onCancel: closeDialog,
      onConfirm: async () => {
        closeDialog();
        await setSetting(SETTING_KEY_CUSTOMER_TOKEN, '');
        await setSetting(SETTING_KEY_CUSTOMER_INFO, '');
        setCustomerToken(null);
        setCustomerInfo(null);
      },
    });
  };

  // ── Plan Selection & Verified Purchase Flow ────────────────────────────────

  const handleSelectPlan = (plan: SaaSPlan) => {
    // If selecting a paid plan without being authenticated, prompt login first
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

  const handleConfirmSubscription = async () => {
    if (!selectedPlan || !customerToken) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Login Required',
        message: 'Please sign in or create an account to activate a paid subscription.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }
    // Move to payment details form
    setPaymentStep('payment_form');
  };

  const handleSubmitPayment = async () => {
    if (!selectedPlan || !customerToken) return;

    if (!transactionRef.trim() || transactionRef.trim().length < 3) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Transaction Reference Required',
        message: 'Please enter your UPI transaction ID, UTR number, or bank reference number so our admin can verify your payment.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    setIsProcessing(true);
    try {
      const res = await fetch(`${configuredUrl}/api/saas/customer/payments/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          planId: selectedPlan.id,
          billingInterval,
          transactionReference: transactionRef.trim(),
          proofNote: proofNote.trim() || undefined,
          paymentMethod: paymentMethodChoice,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Payment submission failed');

      setLastPaymentStatus('submitted');
      setPaymentStep('submitted');
      setTransactionRef('');
      setProofNote('');

      setDialog({
        visible: true,
        type: 'success',
        title: 'Payment Submitted ✓',
        message: `Your payment has been submitted for review.\n\nReference: ${data.receiptNumber}\n\nOur admin will verify your payment and activate your ${selectedPlan.name} plan within 24 hours. You will see the status update here.`,
        confirmLabel: 'Got It',
        onConfirm: () => {
          closeDialog();
          setSelectedPlan(null);
          setPaymentStep('plan_select');
        },
      });
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Submission Failed',
        message: err.message || 'Could not submit payment. Check your connection and try again.',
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
        <Text style={[styles.loadingText, { color: colors.text }]}>Loading Subscription Details...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Header with back navigation */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => onNavigateTab('settings')}
          style={[styles.backBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Subscription & License</Text>
          <Text style={[styles.headerSubtitle, { color: colors.textMuted }]}>
            SaaS Plan, Offline Entitlements & Billing
          </Text>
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

      {/* Account Status Pill */}
      <View
        style={[
          styles.accountBar,
          {
            backgroundColor: colors.cardElevated,
            borderColor: colors.border,
          },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <MaterialCommunityIcons
            name={customerToken ? 'account-check' : 'account-outline'}
            size={20}
            color={customerToken ? '#10b981' : colors.textMuted}
          />
          <View style={{ flex: 1 }}>
            <Text style={[styles.accountLabel, { color: colors.text }]}>
              {customerToken && customerInfo ? customerInfo.businessName : 'Anonymous (Free Tier Mode)'}
            </Text>
            <Text style={[styles.accountSub, { color: colors.textMuted }]}>
              {customerToken && customerInfo ? customerInfo.email : 'No account needed for daily local operations'}
            </Text>
          </View>
        </View>

        {customerToken ? (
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

      {/* 1. Current Entitlement Card */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.card,
            borderColor: getStatusColor(),
            borderWidth: 1.5,
          },
        ]}
      >
        <View style={styles.entitlementHeader}>
          <View style={[styles.planIconBg, { backgroundColor: isDark ? '#431407' : '#fff7ed' }]}>
            <MaterialCommunityIcons name="shield-check" size={24} color={colors.primary} />
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={[styles.planNameText, { color: colors.text }]}>
              {entitlement?.planName || 'Free Plan (Active)'}
            </Text>
            <Text style={[styles.statusMessage, { color: colors.textMuted }]}>
              {offlineStatus.message}
            </Text>
          </View>
          <View
            style={[
              styles.statusBadge,
              { backgroundColor: `${getStatusColor()}20`, borderColor: getStatusColor() },
            ]}
          >
            <Text style={[styles.statusBadgeText, { color: getStatusColor() }]}>
              {offlineStatus.status.toUpperCase().replace('_', ' ')}
            </Text>
          </View>
        </View>

        {/* Local-First Business Data Safety Notice */}
        <View
          style={[
            styles.safetyBox,
            { backgroundColor: isDark ? '#141d26' : '#f0fdf4', borderColor: isDark ? '#1e3a5f' : '#bbf7d0' },
          ]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
            <MaterialCommunityIcons name="database-check" size={16} color="#10b981" />
            <Text style={[styles.safetyTitle, { color: isDark ? '#6ee7b7' : '#15803d' }]}>
              Local-First Offline Architecture
            </Text>
          </View>
          <Text style={[styles.safetyDesc, { color: isDark ? '#94a3b8' : '#334155' }]}>
            All sales, expenses, and inventory data remain stored directly on your phone in SQLite. Your records will never be locked or deleted regardless of subscription status.
          </Text>
        </View>
      </View>

      {/* 2. Available Plans Catalog */}
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Available Plans</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>
          Compare features and upgrade for automated cloud backups and multi-device access
        </Text>
      </View>

      {serverError ? (
        <View
          style={[
            styles.errorCard,
            {
              backgroundColor: isDark ? '#261214' : '#fff1f2',
              borderColor: isDark ? '#5c1d24' : '#fecdd3',
            },
          ]}
        >
          <MaterialCommunityIcons name="cloud-off-outline" size={32} color="#f43f5e" style={{ marginBottom: 6 }} />
          <Text style={[styles.errorTitle, { color: isDark ? '#fda4af' : '#be123c' }]}>
            Unable to Connect to Cloud
          </Text>
          <Text style={[styles.errorDesc, { color: isDark ? '#f43f5e' : '#e11d48' }]}>
            {serverError === 'timeout'
              ? 'Request to cloud server timed out (8s).'
              : `Could not reach backend server at:\n${configuredUrl || 'No URL configured'}`}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <TouchableOpacity
              style={[styles.retryBtn, { backgroundColor: colors.cardElevated, borderColor: colors.border, flex: 1 }]}
              onPress={() => {
                setRefreshing(true);
                loadData();
              }}
            >
              <MaterialCommunityIcons name="reload" size={14} color={colors.primary} />
              <Text style={[styles.retryBtnText, { color: colors.text }]}>Retry</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.retryBtn, { backgroundColor: colors.primary, borderColor: colors.primary, flex: 1 }]}
              onPress={() => onNavigateTab('settings')}
            >
              <MaterialCommunityIcons name="cog-outline" size={14} color="#ffffff" />
              <Text style={[styles.retryBtnText, { color: '#ffffff' }]}>Fix URL in Settings</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : plans.length === 0 ? (
        <View style={[styles.emptyPlansCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ActivityIndicator size="small" color={colors.primary} style={{ marginBottom: 8 }} />
          <Text style={[styles.emptyPlansText, { color: colors.textMuted }]}>Loading live plans from cloud...</Text>
        </View>
      ) : (
        plans.map((plan) => {
          const isCurrent = entitlement?.planId === plan.id;
          const isPaid = (plan.monthlyPrice ?? 0) > 0 || (plan.yearlyPrice ?? 0) > 0;

          return (
            <View
              key={plan.id}
              style={[
                styles.planCard,
                {
                  backgroundColor: colors.card,
                  borderColor: isCurrent ? colors.primary : colors.border,
                  borderWidth: isCurrent ? 2 : 1,
                },
              ]}
            >
              <View style={styles.planCardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.planCardTitle, { color: colors.text }]}>{plan.name}</Text>
                  <Text style={[styles.planCardDesc, { color: colors.textMuted }]}>{plan.description}</Text>
                </View>
                <View style={styles.priceContainer}>
                  <Text style={[styles.priceAmount, { color: colors.primary }]}>
                    {isPaid ? `₹${plan.monthlyPrice}` : 'Free'}
                  </Text>
                  {isPaid && <Text style={[styles.priceInterval, { color: colors.textMuted }]}>/mo</Text>}
                </View>
              </View>

              <View style={styles.featuresList}>
                {(plan.features || []).map((feat, idx) => (
                  <View key={idx} style={styles.featureItem}>
                    <MaterialCommunityIcons name="check" size={14} color="#10b981" />
                    <Text style={[styles.featureText, { color: colors.text }]}>{feat.replace(/_/g, ' ')}</Text>
                  </View>
                ))}
              </View>

              <TouchableOpacity
                style={[
                  styles.selectPlanBtn,
                  {
                    backgroundColor: isCurrent ? colors.cardElevated : colors.primary,
                    borderColor: isCurrent ? colors.border : colors.primary,
                  },
                ]}
                onPress={() => handleSelectPlan(plan)}
                disabled={isCurrent}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.selectPlanBtnText,
                    { color: isCurrent ? colors.textMuted : '#ffffff' },
                  ]}
                >
                  {isCurrent ? 'Current Plan' : isPaid ? 'Upgrade to Plan' : 'Free Usage'}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })
      )}

      {/* ── Customer Auth Modal (Sign In / Register) ──────────────────────── */}
      <Modal
        visible={showAuthModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAuthModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {authMode === 'login' ? 'Sign In to Account' : 'Create Stall Account'}
              </Text>
              <TouchableOpacity onPress={() => setShowAuthModal(false)}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Auth Mode Toggle */}
            <View style={styles.authToggleRow}>
              <TouchableOpacity
                style={[
                  styles.authToggleBtn,
                  authMode === 'login' && { backgroundColor: colors.primary },
                ]}
                onPress={() => setAuthMode('login')}
              >
                <Text style={{ color: authMode === 'login' ? '#fff' : colors.text, fontWeight: '700', fontSize: 12 }}>
                  Sign In
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.authToggleBtn,
                  authMode === 'register' && { backgroundColor: colors.primary },
                ]}
                onPress={() => setAuthMode('register')}
              >
                <Text style={{ color: authMode === 'register' ? '#fff' : colors.text, fontWeight: '700', fontSize: 12 }}>
                  Register
                </Text>
              </TouchableOpacity>
            </View>

            {/* Registration Extra Fields */}
            {authMode === 'register' && (
              <>
                <TextInput
                  style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                  placeholder="Your Name (Stall Owner) *"
                  placeholderTextColor={colors.textSubtle}
                  value={authName}
                  onChangeText={setAuthName}
                />
                <TextInput
                  style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                  placeholder="Stall / Business Name *"
                  placeholderTextColor={colors.textSubtle}
                  value={authBusinessName}
                  onChangeText={setAuthBusinessName}
                />
                <TextInput
                  style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                  placeholder="Phone Number (optional)"
                  placeholderTextColor={colors.textSubtle}
                  keyboardType="phone-pad"
                  value={authPhone}
                  onChangeText={setAuthPhone}
                />
              </>
            )}

            <TextInput
              style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
              placeholder="Email Address *"
              placeholderTextColor={colors.textSubtle}
              keyboardType="email-address"
              autoCapitalize="none"
              value={authEmail}
              onChangeText={setAuthEmail}
            />

            <TextInput
              style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
              placeholder="Password *"
              placeholderTextColor={colors.textSubtle}
              secureTextEntry
              value={authPassword}
              onChangeText={setAuthPassword}
            />

            <TouchableOpacity
              style={[styles.submitAuthBtn, { backgroundColor: colors.primary }]}
              onPress={handleAuthSubmit}
              disabled={isAuthSubmitting}
            >
              {isAuthSubmitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.submitAuthBtnText}>
                  {authMode === 'login' ? 'Sign In & Continue' : 'Create Account & Continue'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Order Confirmation / Payment Submission Modal ────────────────── */}
      <Modal
        visible={Boolean(selectedPlan)}
        transparent
        animationType="slide"
        onRequestClose={() => { setSelectedPlan(null); setPaymentStep('plan_select'); }}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {paymentStep === 'plan_select' ? 'Confirm Subscription' : 'Submit Payment Proof'}
              </Text>
              <TouchableOpacity onPress={() => { setSelectedPlan(null); setPaymentStep('plan_select'); }}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {selectedPlan && paymentStep === 'plan_select' && (
              <>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                  Selected Plan: <Text style={{ color: colors.primary }}>{selectedPlan.name}</Text>
                </Text>

                <View style={styles.intervalRow}>
                  <TouchableOpacity
                    style={[
                      styles.intervalBtn,
                      {
                        backgroundColor: billingInterval === 'monthly' ? colors.primary : colors.cardElevated,
                        borderColor: billingInterval === 'monthly' ? colors.primary : colors.border,
                      },
                    ]}
                    onPress={() => setBillingInterval('monthly')}
                  >
                    <Text style={[styles.intervalText, { color: billingInterval === 'monthly' ? '#fff' : colors.text }]}>
                      Monthly (₹{selectedPlan.monthlyPrice}/mo)
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.intervalBtn,
                      {
                        backgroundColor: billingInterval === 'yearly' ? colors.primary : colors.cardElevated,
                        borderColor: billingInterval === 'yearly' ? colors.primary : colors.border,
                      },
                    ]}
                    onPress={() => setBillingInterval('yearly')}
                  >
                    <Text style={[styles.intervalText, { color: billingInterval === 'yearly' ? '#fff' : colors.text }]}>
                      Yearly (₹{selectedPlan.yearlyPrice}/yr)
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Payment instructions */}
                <View style={[styles.safetyBox, { backgroundColor: isDark ? '#1a2332' : '#eff6ff', borderColor: isDark ? '#1e3a5f' : '#bfdbfe' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                    <MaterialCommunityIcons name="information-outline" size={16} color="#3b82f6" />
                    <Text style={[styles.safetyTitle, { color: isDark ? '#93c5fd' : '#1d4ed8', marginLeft: 6 }]}>
                      How Payment Works
                    </Text>
                  </View>
                  <Text style={[styles.safetyDesc, { color: isDark ? '#94a3b8' : '#334155' }]}>
                    1. Pay ₹{billingInterval === 'yearly' ? selectedPlan.yearlyPrice : selectedPlan.monthlyPrice} via UPI / bank transfer to our account.{'\n'}
                    2. Enter your transaction ID on the next screen.{'\n'}
                    3. Our admin will verify and activate your plan within 24 hours.
                  </Text>
                </View>

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[styles.modalCancelBtn, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}
                    onPress={() => { setSelectedPlan(null); setPaymentStep('plan_select'); }}
                  >
                    <Text style={[styles.modalCancelText, { color: colors.text }]}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.modalConfirmBtn, { backgroundColor: colors.primary }]}
                    onPress={handleConfirmSubscription}
                  >
                    <Text style={styles.modalConfirmText}>I've Made Payment →</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {selectedPlan && paymentStep === 'payment_form' && (
              <>
                <Text style={[styles.inputLabel, { color: colors.textMuted, marginBottom: 4 }]}>
                  Plan: <Text style={{ color: colors.primary }}>{selectedPlan.name}</Text>
                  {'  '}Amount: <Text style={{ color: colors.primary }}>₹{billingInterval === 'yearly' ? selectedPlan.yearlyPrice : selectedPlan.monthlyPrice}</Text>
                </Text>

                <Text style={[styles.inputLabel, { color: colors.text, marginTop: 12, marginBottom: 4 }]}>Payment Method</Text>
                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12 }}>
                  {(['upi_manual', 'manual_bank_transfer', 'cash'] as const).map(method => (
                    <TouchableOpacity
                      key={method}
                      style={[
                        styles.intervalBtn,
                        {
                          backgroundColor: paymentMethodChoice === method ? colors.primary : colors.cardElevated,
                          borderColor: paymentMethodChoice === method ? colors.primary : colors.border,
                          flex: 1,
                        },
                      ]}
                      onPress={() => setPaymentMethodChoice(method)}
                    >
                      <Text style={{ color: paymentMethodChoice === method ? '#fff' : colors.text, fontSize: 11, fontWeight: '600', textAlign: 'center' }}>
                        {method === 'upi_manual' ? 'UPI' : method === 'manual_bank_transfer' ? 'Bank' : 'Cash'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={[styles.inputLabel, { color: colors.text, marginBottom: 4 }]}>
                  Transaction ID / UTR Number *
                </Text>
                <TextInput
                  style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                  placeholder="e.g. UPI123456789 or UTR000111222333"
                  placeholderTextColor={colors.textSubtle}
                  value={transactionRef}
                  onChangeText={setTransactionRef}
                  autoCapitalize="characters"
                />

                <Text style={[styles.inputLabel, { color: colors.text, marginBottom: 4, marginTop: 8 }]}>
                  Additional Note (optional)
                </Text>
                <TextInput
                  style={[styles.authInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                  placeholder="e.g. Paid via GPay to 9876543210"
                  placeholderTextColor={colors.textSubtle}
                  value={proofNote}
                  onChangeText={setProofNote}
                  multiline
                />

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[styles.modalCancelBtn, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}
                    onPress={() => setPaymentStep('plan_select')}
                    disabled={isProcessing}
                  >
                    <Text style={[styles.modalCancelText, { color: colors.text }]}>← Back</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.modalConfirmBtn, { backgroundColor: colors.primary }]}
                    onPress={handleSubmitPayment}
                    disabled={isProcessing}
                  >
                    {isProcessing ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.modalConfirmText}>Submit for Review</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
    fontWeight: '600',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    gap: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  headerSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  accountBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  accountLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  accountSub: {
    fontSize: 10,
    marginTop: 1,
  },
  authActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  authActionText: {
    fontSize: 11,
    fontWeight: '600',
  },
  card: {
    borderRadius: 20,
    padding: 18,
    marginBottom: 20,
  },
  entitlementHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  planIconBg: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  planNameText: {
    fontSize: 16,
    fontWeight: '800',
  },
  statusMessage: {
    fontSize: 11,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  safetyBox: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  safetyTitle: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 6,
  },
  safetyDesc: {
    fontSize: 11,
    lineHeight: 16,
  },
  sectionHeader: {
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  sectionSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  errorCard: {
    padding: 20,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    marginBottom: 14,
  },
  errorTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  errorDesc: {
    fontSize: 11,
    marginTop: 2,
    textAlign: 'center',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  retryBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  emptyPlansCard: {
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    marginBottom: 14,
  },
  emptyPlansText: {
    fontSize: 12,
  },
  planCard: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  planCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  planCardTitle: {
    fontSize: 15,
    fontWeight: 'bold',
  },
  planCardDesc: {
    fontSize: 11,
    marginTop: 2,
    maxWidth: 200,
  },
  priceContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  priceAmount: {
    fontSize: 18,
    fontWeight: '900',
  },
  priceInterval: {
    fontSize: 10,
    marginLeft: 2,
  },
  featuresList: {
    marginVertical: 10,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  featureText: {
    fontSize: 11,
    marginLeft: 6,
    textTransform: 'capitalize',
  },
  selectPlanBtn: {
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    marginTop: 4,
  },
  selectPlanBtnText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  authToggleRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  authToggleBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 10,
  },
  authInput: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
    marginBottom: 10,
  },
  submitAuthBtn: {
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 6,
  },
  submitAuthBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  intervalRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  intervalBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  intervalText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  couponRow: {
    flexDirection: 'row',
    gap: 8,
  },
  couponInput: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 12,
    fontWeight: 'bold',
  },
  applyBtn: {
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  applyBtnText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  couponFeedback: {
    fontSize: 11,
    fontWeight: 'bold',
    marginTop: 6,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  modalCancelBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 12,
    fontWeight: '600',
  },
  modalConfirmBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalConfirmText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: 'bold',
  },
});
