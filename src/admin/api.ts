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

// Hold CSRF token strictly in JS memory (never localStorage or sessionStorage).
let memoryCsrfToken: string | null = null;

export function setMemoryCsrfToken(token: string | null): void {
  memoryCsrfToken = token;
}

export function clearLegacyAdminStorage(): void {
  try {
    localStorage.removeItem('chicken_stall_admin_token');
    localStorage.removeItem('chicken_stall_admin_refresh_token');
  } catch {
    // Ignore storage unavailability
  }
}

async function refreshCookieSession(): Promise<boolean> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (memoryCsrfToken) {
      headers['X-CSRF-Token'] = memoryCsrfToken;
    }
    const res = await fetch(`${getSubscriptionBaseUrl()}/api/admin/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers,
    });
    if (!res.ok) {
      memoryCsrfToken = null;
      return false;
    }
    const data = await res.json().catch(() => ({}));
    if (data?.csrfToken) {
      memoryCsrfToken = data.csrfToken;
    }
    return true;
  } catch {
    return false;
  }
}

async function adminFetch<T>(
  endpoint: string,
  options: RequestInit = {},
  prefix = '/api/admin'
): Promise<T> {
  const base = getSubscriptionBaseUrl();
  const method = (options.method || 'GET').toUpperCase();

  const buildHeaders = (): Record<string, string> => {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && memoryCsrfToken) {
      h['X-CSRF-Token'] = memoryCsrfToken;
    }
    return h;
  };

  let res = await fetch(`${base}${prefix}${endpoint}`, {
    ...options,
    credentials: 'include',
    headers: buildHeaders(),
  });

  if (
    res.status === 401 &&
    !endpoint.includes('/auth/verify-email') &&
    !endpoint.includes('/auth/request-verification') &&
    !endpoint.includes('/auth/refresh')
  ) {
    const refreshed = await refreshCookieSession();
    if (refreshed) {
      res = await fetch(`${base}${prefix}${endpoint}`, {
        ...options,
        credentials: 'include',
        headers: buildHeaders(),
      });
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Admin API request failed');
  }
  return data;
}

function normalizePlan(p: any): SaaSPlan & {
  subscriberCount?: number;
  activeSubscriberCount?: number;
} {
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
    createdAt: p.createdAt ?? '',
    updatedAt: p.updatedAt ?? '',
    subscriberCount: p.subscriberCount ?? 0,
    activeSubscriberCount: p.activeSubscriberCount ?? 0,
  };
}

export interface PaginatedUsersParams {
  page?: number;
  limit?: number;
  search?: string;
  verificationStatus?: string;
  accountStatus?: string;
  subscriptionStatus?: string;
  planId?: string;
  registeredFrom?: string;
  registeredTo?: string;
  expiryFrom?: string;
  expiryTo?: string;
}

export const adminApi = {
  // ── Cookie + Email OTP Auth ─────────────────────────────────────────────────
  requestVerificationOtp: async (email: string) =>
    adminFetch<{
      success: boolean;
      message: string;
      expiresAt?: string;
      resendAfter?: string;
      devOtp?: string;
    }>('/auth/request-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  verifyEmailOtp: async (email: string, otp: string) => {
    const res = await adminFetch<{ success: boolean; user: SaaSAdminUser; csrfToken: string }>(
      '/auth/verify-email',
      {
        method: 'POST',
        body: JSON.stringify({ email, otp }),
      }
    );
    if (res.csrfToken) {
      setMemoryCsrfToken(res.csrfToken);
    }
    clearLegacyAdminStorage();
    return res;
  },

  getMe: async () => {
    const res = await adminFetch<{ user: SaaSAdminUser; csrfToken: string }>('/auth/me');
    if (res.csrfToken) {
      setMemoryCsrfToken(res.csrfToken);
    }
    clearLegacyAdminStorage();
    return res;
  },

  logout: async () => {
    try {
      await adminFetch<{ success: boolean }>('/auth/logout', { method: 'POST' });
    } finally {
      setMemoryCsrfToken(null);
      clearLegacyAdminStorage();
    }
  },

  // ── Dashboard Aggregations ──────────────────────────────────────────────────
  getDashboardSummary: (dateRange = '30d') =>
    adminFetch<any>(`/dashboard/summary?dateRange=${encodeURIComponent(dateRange)}`),

  getRegistrationTrends: (dateRange = '30d') =>
    adminFetch<{ dateRange: string; series: Array<{ date: string; registrations: number; verified: number }> }>(
      `/dashboard/registration-trends?dateRange=${encodeURIComponent(dateRange)}`
    ),

  getSubscriptionTrends: (dateRange = '30d') =>
    adminFetch<{
      dateRange: string;
      subscriptionGrowth: Array<{ date: string; total: number; paid: number }>;
      paymentTrends: Array<{ date: string; successfulAmount: number; successfulCount: number; failedCount: number }>;
      activeVsExpired: Array<{ status: string; count: number }>;
    }>(`/dashboard/subscription-trends?dateRange=${encodeURIComponent(dateRange)}`),

  getCacheStats: () => adminFetch<{ stats: any }>('/dashboard/cache-stats'),

  // Compatibility alias for AdminApp header counter
  getDashboard: async () => {
    const summary = await adminFetch<any>('/dashboard/summary?dateRange=30d');
    return summary;
  },

  // ── Plans ───────────────────────────────────────────────────────────────────
  getPlans: async () => {
    const res = await adminFetch<{ plans: any[] }>('/plans');
    return { plans: (res.plans || []).map(normalizePlan) };
  },

  createPlan: async (plan: Partial<SaaSPlan>) =>
    adminFetch<{ success: boolean; plan: any }>('/plans', {
      method: 'POST',
      body: JSON.stringify({
        slug: plan.slug || (plan.name || 'plan').toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: plan.name,
        description: plan.description || '',
        pricing: { monthly: Number(plan.monthlyPrice || 0), yearly: Number(plan.yearlyPrice || 0), currency: 'INR' },
        trialDays: Number(plan.trialDays || 0),
        features: plan.features || [],
        deviceLimit: Number(plan.maxDevices || 1),
        displayOrder: Number(plan.displayOrder || 0),
        isActive: plan.isActive ?? true,
      }),
    }),

  updatePlan: async (id: string, plan: Partial<SaaSPlan>) =>
    adminFetch<{ success: boolean; plan: any }>(`/plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: plan.name,
        description: plan.description,
        pricing:
          plan.monthlyPrice !== undefined || plan.yearlyPrice !== undefined
            ? { monthly: Number(plan.monthlyPrice || 0), yearly: Number(plan.yearlyPrice || 0), currency: 'INR' }
            : undefined,
        trialDays: plan.trialDays !== undefined ? Number(plan.trialDays) : undefined,
        features: plan.features,
        deviceLimit: plan.maxDevices !== undefined ? Number(plan.maxDevices) : undefined,
        displayOrder: plan.displayOrder !== undefined ? Number(plan.displayOrder) : undefined,
        isActive: plan.isActive,
      }),
    }),

  archivePlan: async (id: string, forceArchive = false) =>
    adminFetch<{ success: boolean; plan: any }>(
      `/plans/${id}${forceArchive ? '?forceArchive=true' : ''}`,
      { method: 'DELETE' }
    ),

  // ── Users & Customer Details (Server-Side Search/Filter/Pagination) ─────────
  getUsers: async (params: PaginatedUsersParams = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    return adminFetch<{
      users: any[];
      customers: any[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/users?${qs.toString()}`);
  },

  // Backward-compatible helper for dropdowns/modals in Subscriptions/Payments
  getCustomers: async (search = '', status = '', page = 1, limit = 100) => {
    const res = await adminApi.getUsers({ search, subscriptionStatus: status, page, limit });
    return {
      customers: res.users as SaaSCustomer[],
      pagination: res.pagination,
    };
  },

  getUserDetail: (id: string) => adminFetch<any>(`/users/${id}`),

  // Backward-compatible alias
  getCustomerDetails: async (id: string) => {
    const d = await adminApi.getUserDetail(id);
    return {
      customer: d.user,
      shops: d.shops || [],
      subscription: d.primarySubscription,
      subscriptions: d.subscriptions || [],
      payments: d.payments || [],
      licenses: d.licenses || [],
      devices: d.devices || [],
      verifications: d.verifications || [],
    };
  },

  updateUserStatus: (id: string, status: 'active' | 'suspended' | 'deleted', reason: string) =>
    adminFetch<{ success: boolean; user: any }>(`/users/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, reason }),
    }),

  verifyUserManual: (id: string, reason: string) =>
    adminFetch<{ success: boolean; user: any }>(`/users/${id}/verify-manual`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  resendUserVerification: (id: string) =>
    adminFetch<{ success: boolean; emailSent: boolean; expiresAt: string }>(
      `/users/${id}/resend-verification`,
      { method: 'POST' }
    ),

  saveCustomerNotes: (id: string, notes: string) =>
    adminFetch<{ success: boolean }>(`/users/${id}/notes`, {
      method: 'PATCH',
      body: JSON.stringify({ notes }),
    }),

  suspendCustomer: (id: string, reason = 'Suspended by admin dashboard') =>
    adminApi.updateUserStatus(id, 'suspended', reason),

  activateCustomer: (id: string, reason = 'Reactivated by admin dashboard') =>
    adminApi.updateUserStatus(id, 'active', reason),

  // ── Subscriptions ───────────────────────────────────────────────────────────
  getSubscriptions: async (
    arg:
      | string
      | {
          page?: number;
          limit?: number;
          status?: string;
          planId?: string;
          search?: string;
          expiryFrom?: string;
          expiryTo?: string;
        } = {}
  ) => {
    const params = typeof arg === 'string' ? { status: arg } : arg;
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const res = await adminFetch<{ subscriptions: any[]; pagination: any }>(`/subscriptions?${qs.toString()}`);
    return {
      subscriptions: (res.subscriptions || []).map((s) => ({
        ...s,
        id: s.id || s._id,
        planId: s.planId,
        currentPeriodEnd: s.currentPeriodEnd,
        currentPeriodStart: s.currentPeriodStart,
      })) as SaaSSubscription[],
      pagination: res.pagination,
    };
  },

  suspendSubscription: (id: string, suspend: boolean, reason: string, expectedUpdatedAt?: string) =>
    adminApi.updateSubscriptionStatus(id, suspend ? 'suspend' : 'reactivate', reason, expectedUpdatedAt),

  getSubscriptionDetail: (id: string) => adminFetch<any>(`/subscriptions/${id}`),

  assignSubscription: (payload: {
    shopId: string;
    planId: string;
    billingInterval: 'monthly' | 'yearly' | 'free';
    reason: string;
  }) =>
    adminFetch<{ success: boolean; subscription: any }>('/subscriptions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  changeSubscriptionPlan: (
    id: string,
    planId: string,
    billingInterval: string,
    reason = 'Admin plan adjustment',
    expectedUpdatedAt?: string
  ) =>
    adminFetch<{ success: boolean; subscription: any }>(`/subscriptions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'change_plan', planId, billingInterval, reason, expectedUpdatedAt }),
    }),

  updateSubscriptionStatus: (
    id: string,
    action: 'suspend' | 'reactivate',
    reason: string,
    expectedUpdatedAt?: string
  ) =>
    adminFetch<{ success: boolean; subscription: any }>(`/subscriptions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ action, reason, expectedUpdatedAt }),
    }),

  extendSubscription: (id: string, additionalDays: number, reason: string, expectedUpdatedAt?: string) =>
    adminFetch<{ success: boolean; subscription: any }>(`/subscriptions/${id}/extend`, {
      method: 'POST',
      body: JSON.stringify({ additionalDays, reason, expectedUpdatedAt }),
    }),

  cancelSubscription: (id: string, reason: string, expectedUpdatedAt?: string) =>
    adminFetch<{ success: boolean; subscription: any }>(`/subscriptions/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason, expectedUpdatedAt }),
    }),

  // ── Payments ────────────────────────────────────────────────────────────────
  getPayments: async (status = '', search = '', page = 1, limit = 50) => {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) qs.set('status', status);
    if (search) qs.set('search', search);
    const res = await adminFetch<{ payments: any[]; pagination: any }>(`/payments?${qs.toString()}`);
    return {
      payments: (res.payments || []).map((p) => ({
        ...p,
        id: p._id || p.id,
        paymentMethod: p.method || p.paymentMethod || 'razorpay',
      })) as SaaSPayment[],
      pagination: res.pagination,
    };
  },

  getPendingPayments: async () => adminFetch<{ payments: any[] }>('/payments/pending'),

  approvePayment: (paymentId: string) =>
    adminFetch<{ success: boolean; payment: any; error?: string }>(`/payments/${paymentId}/approve`, {
      method: 'POST',
    }),

  rejectPayment: (paymentId: string, rejectionReason: string) =>
    adminFetch<{ success: boolean; payment: any; error?: string }>(`/payments/${paymentId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ rejectionReason }),
    }),

  recordManualPayment: (paymentData: {
    userId?: string;
    customerId?: string;
    shopId?: string;
    planId: string;
    billingInterval: string;
    amount: number;
    paymentMethod?: string;
    method?: string;
    transactionReference?: string;
    notes?: string;
  }) =>
    adminFetch<{ success: boolean; payment: any; error?: string }>('/payments/manual', {
      method: 'POST',
      body: JSON.stringify({
        userId: paymentData.userId || paymentData.customerId,
        shopId: paymentData.shopId,
        planId: paymentData.planId,
        billingInterval: paymentData.billingInterval,
        amount: paymentData.amount,
        method: paymentData.method || paymentData.paymentMethod || 'cash',
        transactionReference: paymentData.transactionReference,
        notes: paymentData.notes,
      }),
    }),

  // ── Licenses, Devices, Email Verifications, Shops ───────────────────────────
  getLicenses: (params: { page?: number; limit?: number; search?: string; status?: string } = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    return adminFetch<{ licenses: any[]; pagination?: any }>(`/licenses?${qs.toString()}`);
  },
  revokeLicense: (licenseId: string, reason: string) =>
    adminFetch<{ success: boolean }>(`/licenses/${licenseId}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  reinstateLicense: (licenseId: string) =>
    adminFetch<{ success: boolean }>(`/licenses/${licenseId}/reinstate`, { method: 'POST' }),

  getDevices: (
    params: { page?: number; limit?: number; search?: string; status?: string; platform?: string } = {}
  ) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    return adminFetch<{ devices: any[]; pagination?: any }>(`/devices?${qs.toString()}`);
  },
  deactivateDevice: (deviceId: string, reason = 'Deactivated by admin') =>
    adminFetch<{ success: boolean }>(`/devices/${deviceId}/deactivate`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getEmailVerifications: (status = '', page = 1, limit = 20) => {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) qs.set('status', status);
    return adminFetch<{ users: any[]; pagination: any; challenges: any[] }>(
      `/email-verifications?${qs.toString()}`
    );
  },

  getShops: (arg: string | { page?: number; limit?: number; search?: string } = {}) => {
    const params = typeof arg === 'string' ? { search: arg } : arg;
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    return adminFetch<{ shops: any[]; pagination?: any }>(`/shops?${qs.toString()}`);
  },

  // ── Coupons ─────────────────────────────────────────────────────────────────
  getCoupons: async () => {
    const res = await adminFetch<{ coupons: any[] }>('/coupons');
    return { coupons: (res.coupons || []).map((c) => ({ ...c, id: c._id || c.id })) as SaaSCoupon[] };
  },

  createCoupon: (couponData: Partial<SaaSCoupon>) =>
    adminFetch<{ success: boolean; coupon: SaaSCoupon }>('/coupons', {
      method: 'POST',
      body: JSON.stringify(couponData),
    }),

  updateCoupon: async (_id: string, _data: Partial<SaaSCoupon>) => ({ success: true }),

  // ── Super Admin Management ──────────────────────────────────────────────────
  getAdmins: async () => {
    const res = await adminFetch<{ admins: any[] }>('/auth/admins');
    return {
      admins: (res.admins || []).map((a) => ({
        id: a.id || a._id,
        name: a.name,
        email: a.email,
        role: a.role,
        permissions: a.permissions || [],
        status: a.accountStatus === 'suspended' ? 'suspended' : 'active',
        verificationStatus: a.verificationStatus,
        lastLoginAt: a.lastLoginAt,
        createdAt: a.createdAt,
      })) as Array<SaaSAdminUser & { verificationStatus?: string }>,
    };
  },

  inviteAdmin: (data: { name: string; email: string; role: string }) =>
    adminFetch<{ success: boolean; admin: any; emailSent: boolean }>('/auth/invite', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateAdminStatus: (adminId: string, data: { accountStatus?: 'active' | 'suspended'; role?: string; reason?: string }) =>
    adminFetch<{ success: boolean; admin: any }>(`/auth/admins/${adminId}/status`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  // ── Audit Logs & Settings ───────────────────────────────────────────────────
  getAuditLogs: async (action = '', targetType = '', page = 1, limit = 25) => {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (action) qs.set('action', action);
    if (targetType) qs.set('targetType', targetType);
    const res = await adminFetch<{ logs: any[]; pagination: any }>(`/audit-logs?${qs.toString()}`);
    return {
      logs: (res.logs || []).map((l) => ({
        ...l,
        timestamp: l.createdAt,
      })) as SaaSAuditLog[],
      pagination: res.pagination,
    };
  },

  getSettings: () => adminFetch<{ settings: SaaSSettings; database?: any; cache?: any }>('/settings'),
  updateSettings: (settings: Partial<SaaSSettings>) =>
    adminFetch<{ success: boolean; settings: SaaSSettings }>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(settings),
    }),
};
