import {
  SaaSPlan,
  SaaSCustomer,
  SaaSSubscription,
  SaaSPayment,
  SaaSCoupon,
  SaaSAuditLog,
  SaaSAdminUser,
  SaaSSettings,
} from '../../shared/src/types';
import { getSubscriptionBaseUrl } from '../services/subscriptionApi';

const ADMIN_TOKEN_KEY = 'chicken_stall_admin_token';
const ADMIN_REFRESH_KEY = 'chicken_stall_admin_refresh_token';

export function getAdminToken(): string | null {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function setAdminToken(token: string, refreshToken?: string): void {
  localStorage.setItem(ADMIN_TOKEN_KEY, token);
  if (refreshToken) {
    localStorage.setItem(ADMIN_REFRESH_KEY, refreshToken);
  }
}

export function clearAdminToken(): void {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  localStorage.removeItem(ADMIN_REFRESH_KEY);
}

async function refreshAdminToken(): Promise<string | null> {
  const rt = localStorage.getItem(ADMIN_REFRESH_KEY);
  if (!rt) return null;
  try {
    const res = await fetch(`${getSubscriptionBaseUrl()}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt }),
    });
    if (!res.ok) {
      clearAdminToken();
      return null;
    }
    const data = await res.json();
    if (data?.tokens?.accessToken) {
      setAdminToken(data.tokens.accessToken, data.tokens.refreshToken);
      return data.tokens.accessToken;
    }
    return null;
  } catch {
    return null;
  }
}

async function adminFetch<T>(endpoint: string, options: RequestInit = {}, v1Prefix = '/api/v1/admin'): Promise<T> {
  const base = getSubscriptionBaseUrl();
  const buildHeaders = (token: string | null): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  let token = getAdminToken();
  let res = await fetch(`${base}${v1Prefix}${endpoint}`, {
    ...options,
    headers: buildHeaders(token),
  });

  if (res.status === 401 && !endpoint.includes('/login')) {
    const renewed = await refreshAdminToken();
    if (renewed) {
      res = await fetch(`${base}${v1Prefix}${endpoint}`, {
        ...options,
        headers: buildHeaders(renewed),
      });
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Admin API request failed');
  }
  return data;
}

function normalizePlan(p: any): SaaSPlan {
  return {
    id: p._id || p.id,
    name: p.name,
    slug: p.slug,
    description: p.description || '',
    monthlyPrice: p.pricing?.monthly ?? p.monthlyPrice ?? 0,
    yearlyPrice: p.pricing?.yearly ?? p.yearlyPrice ?? 0,
    trialDays: p.trialDays ?? 0,
    billingInterval: (p.pricing?.monthly ?? 0) === 0 && p.slug === 'free' ? 'free_trial' : 'monthly',
    maxDevices: p.deviceLimit ?? p.maxDevices ?? 1,
    features: p.features || [],
    entitlements: p.entitlements || {},
    displayOrder: p.displayOrder ?? 0,
    isActive: p.isActive ?? true,
    isArchived: p.isArchived ?? false,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function normalizeCustomer(c: any): SaaSCustomer {
  return {
    id: c._id || c.id,
    name: c.name,
    email: c.email,
    phone: c.phone || '',
    businessName: c.businessName || '',
    status: c.accountStatus || c.status || 'active',
    isEmailVerified: c.verificationStatus === 'verified',
    emailVerifiedAt: c.verifiedAt || undefined,
    devices: [],
    adminNotes: c.adminNotes || '',
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

function normalizeSubscription(s: any): SaaSSubscription {
  return {
    id: s._id || s.id,
    customerId: s.userId?._id || s.userId || s.customerId,
    customerEmail: s.userId?.email || s.customerEmail || '',
    customerName: s.shopId?.name ? `${s.userId?.name || 'Owner'} — ${s.shopId.name}` : (s.userId?.name || s.customerName || 'Shop'),
    planId: s.planId?._id || s.planId,
    planName: s.planName,
    status: s.status,
    billingInterval: s.billingInterval,
    amount: s.amount ?? 0,
    currency: s.currency || 'INR',
    startDate: s.startDate,
    currentPeriodStart: s.currentPeriodStart,
    currentPeriodEnd: s.currentPeriodEnd,
    gracePeriodEnd: s.gracePeriodEnd,
    cancelledAt: s.cancelledAt || null,
    cancelReason: s.cancelReason || null,
    rejectionReason: s.rejectionReason || null,
    autoRenew: Boolean(s.autoRenew),
    latestPaymentId: s.latestPaymentId || null,
    history: s.history || [],
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

function normalizePayment(p: any): SaaSPayment {
  return {
    id: p._id || p.id,
    customerId: p.userId?._id || p.userId || p.customerId,
    customerEmail: p.userId?.email || p.customerEmail || '',
    customerName: p.shopId?.name ? `${p.userId?.name || 'Owner'} (${p.shopId.name})` : (p.userId?.name || p.customerName || ''),
    subscriptionId: p.subscriptionId?._id || p.subscriptionId || '',
    planId: p.planId?._id || p.planId || '',
    planName: p.planName,
    amount: p.amount,
    currency: p.currency || 'INR',
    paymentMethod: p.method || p.paymentMethod || 'upi_manual',
    status: p.status,
    transactionReference: p.transactionReference,
    receiptNumber: p.receiptNumber,
    recordedBy: p.recordedBy || 'customer',
    proofNote: p.proofNote || null,
    rejectionReason: p.rejectionReason || null,
    notes: p.notes || null,
    createdAt: p.createdAt,
  };
}

export const adminApi = {
  // Auth
  login: async (email: string, password: string) => {
    const res = await adminFetch<{ success: boolean; tokens: { accessToken: string; refreshToken: string }; user: any }>(
      '/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
      '/api/v1/auth'
    );
    if (!['super_admin', 'admin', 'support_staff', 'finance_manager'].includes(res.user?.role)) {
      throw new Error('This account does not have Administrator privileges.');
    }
    return {
      success: true,
      token: res.tokens.accessToken,
      refreshToken: res.tokens.refreshToken,
      admin: {
        id: res.user.id,
        name: res.user.name,
        email: res.user.email,
        role: res.user.role,
        permissions: res.user.role === 'super_admin' ? ['*'] : [res.user.role],
        status: res.user.accountStatus,
        createdAt: res.user.createdAt,
      } as SaaSAdminUser,
    };
  },

  getMe: async () => {
    const res = await adminFetch<{ user: any }>('/me', {}, '/api/v1/auth');
    if (!['super_admin', 'admin', 'support_staff', 'finance_manager'].includes(res.user?.role)) {
      throw new Error('Forbidden: not an admin account');
    }
    return {
      admin: {
        id: res.user.id,
        name: res.user.name,
        email: res.user.email,
        role: res.user.role,
        permissions: res.user.role === 'super_admin' ? ['*'] : [res.user.role],
        status: res.user.accountStatus,
        createdAt: res.user.createdAt,
      } as SaaSAdminUser,
    };
  },

  // Dashboard
  getDashboard: async () => {
    const res = await adminFetch<any>('/dashboard');
    return {
      metrics: {
        ...res.metrics,
        failedPaymentsCount: res.metrics.pendingApprovalsCount || 0,
        conversionRate:
          res.metrics.totalShops > 0
            ? `${Math.round((res.metrics.activeSubs / res.metrics.totalShops) * 100)}%`
            : '0%',
      },
      upcomingExpirations: [] as SaaSSubscription[],
      recentCustomers: (res.recentCustomers || []).map(normalizeCustomer),
      recentPayments: (res.recentPayments || []).map(normalizePayment),
      database: res.database,
    };
  },

  // Customers
  getCustomers: async (search = '', status = '') => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    const res = await adminFetch<{ customers: any[] }>(`/customers?${params.toString()}`);
    return { customers: (res.customers || []).map(normalizeCustomer) };
  },

  getCustomerDetails: async (id: string) => {
    const [custRes, shopsRes, paymentsRes] = await Promise.all([
      adminApi.getCustomers(),
      adminApi.getShops(),
      adminApi.getPayments(),
    ]);
    const customer = custRes.customers.find((c) => c.id === id) || custRes.customers[0];
    const shopEntry = shopsRes.shops.find((s: any) => s.shop?.ownerId?._id === id || s.shop?.ownerId === id);
    return {
      customer,
      subscription: shopEntry?.subscription ? normalizeSubscription(shopEntry.subscription) : null,
      payments: paymentsRes.payments.filter((p) => p.customerId === id),
    };
  },

  updateCustomerStatus: async (id: string, status: 'active' | 'suspended') =>
    adminFetch<{ success: boolean; customer: any }>(`/customers/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ accountStatus: status }),
    }),

  updateCustomerNotes: async (_id: string, _adminNotes: string) => ({ success: true }),

  // Shops
  getShops: async (search = '') =>
    adminFetch<{ shops: any[] }>(`/shops${search ? `?search=${encodeURIComponent(search)}` : ''}`),

  // Subscriptions
  getSubscriptions: async (status = '') => {
    const res = await adminFetch<{ subscriptions: any[] }>(
      `/subscriptions${status ? `?status=${encodeURIComponent(status)}` : ''}`
    );
    return { subscriptions: (res.subscriptions || []).map(normalizeSubscription) };
  },

  extendSubscription: async (id: string, days: number, reason: string) =>
    adminFetch<{ success: boolean; subscription: any }>(`/subscriptions/${id}/extend`, {
      method: 'POST',
      body: JSON.stringify({ days, reason }),
    }),

  changeSubscriptionPlan: async (id: string, planId: string, billingInterval = 'monthly') =>
    adminFetch<{ success: boolean; subscription: any }>(`/subscriptions/${id}/change-plan`, {
      method: 'POST',
      body: JSON.stringify({ planId, billingInterval }),
    }),

  suspendSubscription: async (id: string, suspend: boolean, reason: string) =>
    adminFetch<{ success: boolean; subscription: any }>(`/subscriptions/${id}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ suspend, reason }),
    }),

  cancelSubscription: async (id: string, reason: string) =>
    adminFetch<{ success: boolean; subscription: any }>(`/subscriptions/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  // Plans (read on /admin/plans, write on /super-admin/plans)
  getPlans: async () => {
    const res = await adminFetch<{ plans: any[] }>('/plans');
    return { plans: (res.plans || []).map(normalizePlan) };
  },

  createPlan: async (planData: Partial<SaaSPlan>) =>
    adminFetch<{ success: boolean; plan: any }>(
      '/plans',
      {
        method: 'POST',
        body: JSON.stringify({
          slug: planData.slug,
          name: planData.name,
          description: planData.description,
          pricing: {
            monthly: Number(planData.monthlyPrice ?? 0),
            yearly: Number(planData.yearlyPrice ?? 0),
            currency: 'INR',
          },
          trialDays: Number(planData.trialDays ?? 0),
          features: planData.features || [],
          deviceLimit: Number(planData.maxDevices ?? 1),
          displayOrder: Number(planData.displayOrder ?? 10),
          isActive: planData.isActive ?? true,
        }),
      },
      '/api/v1/super-admin'
    ),

  updatePlan: async (id: string, planData: Partial<SaaSPlan>) =>
    adminFetch<{ success: boolean; plan: any }>(
      `/plans/${id}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          name: planData.name,
          description: planData.description,
          pricing: {
            monthly: Number(planData.monthlyPrice ?? 0),
            yearly: Number(planData.yearlyPrice ?? 0),
            currency: 'INR',
          },
          trialDays: Number(planData.trialDays ?? 0),
          features: planData.features || [],
          deviceLimit: Number(planData.maxDevices ?? 1),
          displayOrder: Number(planData.displayOrder ?? 10),
          isActive: planData.isActive ?? true,
        }),
      },
      '/api/v1/super-admin'
    ),

  archivePlan: async (id: string) =>
    adminFetch<{ success: boolean }>(`/plans/${id}`, { method: 'DELETE' }, '/api/v1/super-admin'),

  // Payments
  getPayments: async (status = '', search = '') => {
    const res = await adminFetch<{ payments: any[] }>(
      `/payments${status ? `?status=${encodeURIComponent(status)}` : ''}`
    );
    let mapped = (res.payments || []).map(normalizePayment);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      mapped = mapped.filter(
        (p) =>
          p.customerName.toLowerCase().includes(q) ||
          p.customerEmail.toLowerCase().includes(q) ||
          p.transactionReference.toLowerCase().includes(q) ||
          p.receiptNumber.toLowerCase().includes(q)
      );
    }
    return { payments: mapped };
  },

  recordManualPayment: async (data: {
    customerId: string;
    shopId?: string;
    planId: string;
    billingInterval: string;
    amount: number;
    paymentMethod: string;
    transactionReference: string;
    notes: string;
  }) => {
    let shopId = data.shopId;
    if (!shopId) {
      const shopsRes = await adminApi.getShops();
      const match = shopsRes.shops.find(
        (s: any) => s.shop?.ownerId?._id === data.customerId || s.shop?.ownerId === data.customerId
      );
      shopId = match?.shop?._id;
    }
    if (!shopId) {
      throw new Error('Selected customer has no registered shop yet.');
    }
    return adminFetch<{ success: boolean; payment: any }>('/payments/manual', {
      method: 'POST',
      body: JSON.stringify({
        userId: data.customerId,
        shopId,
        planId: data.planId,
        billingInterval: data.billingInterval === 'yearly' ? 'yearly' : 'monthly',
        amount: data.amount,
        method: data.paymentMethod === 'cash' || data.paymentMethod === 'manual_bank_transfer' ? data.paymentMethod : 'upi_manual',
        transactionReference: data.transactionReference,
        notes: data.notes,
      }),
    });
  },

  getPendingPayments: async () => {
    const res = await adminFetch<{ payments: any[] }>('/payments/pending');
    return {
      payments: (res.payments || []).map((p) => ({
        ...normalizePayment(p),
        isEmailVerified: p.userId?.verificationStatus === 'verified',
      })),
    };
  },

  approvePayment: async (paymentId: string) =>
    adminFetch<{ success: boolean; message?: string; error?: string }>(`/payments/${paymentId}/approve`, {
      method: 'POST',
    }),

  rejectPayment: async (paymentId: string, rejectionReason: string) =>
    adminFetch<{ success: boolean; message?: string; error?: string }>(`/payments/${paymentId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ rejectionReason }),
    }),

  // Licenses & Devices
  getLicenses: async () => adminFetch<{ licenses: any[] }>('/licenses'),
  revokeLicense: async (licenseId: string, reason: string) =>
    adminFetch<{ success: boolean }>(`/licenses/${licenseId}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  reinstateLicense: async (licenseId: string) =>
    adminFetch<{ success: boolean }>(`/licenses/${licenseId}/reinstate`, { method: 'POST' }),

  getDevices: async () => adminFetch<{ devices: any[] }>('/devices'),
  deactivateDevice: async (deviceId: string, reason = 'Deactivated by administrator') =>
    adminFetch<{ success: boolean }>(`/devices/${deviceId}/deactivate`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  // Coupons
  getCoupons: async () => {
    const res = await adminFetch<{ coupons: any[] }>('/coupons');
    return {
      coupons: (res.coupons || []).map((c) => ({ ...c, id: c._id || c.id })) as SaaSCoupon[],
    };
  },

  createCoupon: async (couponData: Partial<SaaSCoupon>) =>
    adminFetch<{ success: boolean; coupon: SaaSCoupon }>('/coupons', {
      method: 'POST',
      body: JSON.stringify(couponData),
    }),

  updateCoupon: async (_id: string, _data: Partial<SaaSCoupon>) => ({ success: true }),

  // Super Admin Users
  getAdmins: async () => {
    const res = await adminFetch<{ admins: any[] }>('/admins', {}, '/api/v1/super-admin');
    return {
      admins: (res.admins || []).map((a) => ({
        id: a._id || a.id,
        name: a.name,
        email: a.email,
        role: a.role,
        permissions: a.permissions || [],
        status: a.accountStatus === 'suspended' ? 'inactive' : 'active',
        lastLoginAt: a.lastLoginAt,
        createdAt: a.createdAt,
      })) as SaaSAdminUser[],
    };
  },

  createAdmin: async (adminData: { name: string; email: string; password: string; role: string }) =>
    adminFetch<{ success: boolean; admin: SaaSAdminUser }>(
      '/admins',
      { method: 'POST', body: JSON.stringify(adminData) },
      '/api/v1/super-admin'
    ),

  // Audit Logs
  getAuditLogs: async (action = '', targetType = '') => {
    const params = new URLSearchParams();
    if (action) params.set('action', action);
    if (targetType) params.set('targetType', targetType);
    const res = await adminFetch<{ logs: any[] }>(`/audit-logs?${params.toString()}`);
    return {
      logs: (res.logs || []).map((l) => ({
        id: l._id || l.id,
        adminId: l.actorId || '',
        adminName: l.actorEmail,
        adminEmail: l.actorEmail,
        adminRole: l.actorRole,
        action: l.action,
        targetType: l.targetType,
        targetId: l.targetId,
        targetLabel: l.targetLabel,
        details: l.details,
        ipAddress: l.ipAddress,
        timestamp: l.createdAt,
      })) as SaaSAuditLog[],
    };
  },

  // Settings & MongoDB Health
  getSettings: async () => adminFetch<{ settings: SaaSSettings; database: any }>('/settings'),
  updateSettings: async (settings: Partial<SaaSSettings>) =>
    adminFetch<{ success: boolean; settings: SaaSSettings }>(
      '/settings',
      { method: 'PUT', body: JSON.stringify(settings) },
      '/api/v1/super-admin'
    ),
};
