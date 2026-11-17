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

const ADMIN_TOKEN_KEY = 'chicken_stall_admin_token';

export function getAdminToken(): string | null {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function setAdminToken(token: string): void {
  localStorage.setItem(ADMIN_TOKEN_KEY, token);
}

export function clearAdminToken(): void {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
}

async function adminFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`/api/admin${endpoint}`, {
    ...options,
    headers,
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Admin API request failed');
  }

  return data;
}

export const adminApi = {
  // Auth
  login: async (email: string, password: string) =>
    adminFetch<{ success: boolean; token: string; admin: SaaSAdminUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  getMe: async () =>
    adminFetch<{ admin: SaaSAdminUser }>('/auth/me'),

  // Dashboard
  getDashboard: async () =>
    adminFetch<{
      metrics: {
        totalCustomers: number;
        activeSubs: number;
        trialSubs: number;
        pastDueSubs: number;
        expiredSubs: number;
        cancelledSubs: number;
        mrr: number;
        arr: number;
        totalRevenue: number;
        failedPaymentsCount: number;
        conversionRate: string;
        totalPlansCount: number;
      };
      upcomingExpirations: SaaSSubscription[];
      recentCustomers: SaaSCustomer[];
      recentPayments: SaaSPayment[];
    }>('/dashboard'),

  // Customers
  getCustomers: async (search = '', status = '', plan = '') => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (plan) params.set('plan', plan);
    return adminFetch<{ customers: SaaSCustomer[] }>(`/customers?${params.toString()}`);
  },

  getCustomerDetails: async (id: string) =>
    adminFetch<{
      customer: SaaSCustomer;
      subscription: SaaSSubscription | null;
      payments: SaaSPayment[];
    }>(`/customers/${id}`),

  updateCustomerStatus: async (id: string, status: 'active' | 'suspended') =>
    adminFetch<{ success: boolean; customer: SaaSCustomer }>(`/customers/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  updateCustomerNotes: async (id: string, adminNotes: string) =>
    adminFetch<{ success: boolean; customer: SaaSCustomer }>(`/customers/${id}/notes`, {
      method: 'PATCH',
      body: JSON.stringify({ adminNotes }),
    }),

  // Subscriptions
  getSubscriptions: async (status = '') =>
    adminFetch<{ subscriptions: SaaSSubscription[] }>(`/subscriptions${status ? `?status=${status}` : ''}`),

  extendSubscription: async (id: string, days: number, reason: string) =>
    adminFetch<{ success: boolean; subscription: SaaSSubscription }>(`/subscriptions/${id}/extend`, {
      method: 'POST',
      body: JSON.stringify({ days, reason }),
    }),

  changeSubscriptionPlan: async (id: string, planId: string, billingInterval = 'monthly') =>
    adminFetch<{ success: boolean; subscription: SaaSSubscription }>(`/subscriptions/${id}/change-plan`, {
      method: 'POST',
      body: JSON.stringify({ planId, billingInterval }),
    }),

  cancelSubscription: async (id: string, reason: string) =>
    adminFetch<{ success: boolean; subscription: SaaSSubscription }>(`/subscriptions/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  // Plans
  getPlans: async () =>
    adminFetch<{ plans: SaaSPlan[] }>('/plans'),

  createPlan: async (planData: Partial<SaaSPlan>) =>
    adminFetch<{ success: boolean; plan: SaaSPlan }>('/plans', {
      method: 'POST',
      body: JSON.stringify(planData),
    }),

  updatePlan: async (id: string, planData: Partial<SaaSPlan>) =>
    adminFetch<{ success: boolean; plan: SaaSPlan }>(`/plans/${id}`, {
      method: 'PUT',
      body: JSON.stringify(planData),
    }),

  archivePlan: async (id: string) =>
    adminFetch<{ success: boolean; message: string }>(`/plans/${id}`, {
      method: 'DELETE',
    }),

  // Payments
  getPayments: async (status = '', search = '') => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (search) params.set('search', search);
    return adminFetch<{ payments: SaaSPayment[] }>(`/payments?${params.toString()}`);
  },

  recordManualPayment: async (data: {
    customerId: string;
    planId: string;
    billingInterval: string;
    amount: number;
    paymentMethod: string;
    transactionReference: string;
    notes: string;
  }) =>
    adminFetch<{ success: boolean; payment: SaaSPayment }>('/payments/manual', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getPendingPayments: async () =>
    adminFetch<{ payments: any[] }>('/payments/pending'),

  approvePayment: async (paymentId: string) =>
    adminFetch<{ success: boolean; message?: string; error?: string }>(`/payments/${paymentId}/approve`, {
      method: 'POST',
    }),

  rejectPayment: async (paymentId: string, rejectionReason: string) =>
    adminFetch<{ success: boolean; message?: string; error?: string }>(`/payments/${paymentId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ rejectionReason }),
    }),

  // Coupons
  getCoupons: async () =>
    adminFetch<{ coupons: SaaSCoupon[] }>('/coupons'),

  createCoupon: async (couponData: Partial<SaaSCoupon>) =>
    adminFetch<{ success: boolean; coupon: SaaSCoupon }>('/coupons', {
      method: 'POST',
      body: JSON.stringify(couponData),
    }),

  updateCoupon: async (id: string, data: Partial<SaaSCoupon>) =>
    adminFetch<{ success: boolean; coupon: SaaSCoupon }>(`/coupons/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  // Admins
  getAdmins: async () =>
    adminFetch<{ admins: SaaSAdminUser[] }>('/admins'),

  createAdmin: async (adminData: { name: string; email: string; password: string; role: string }) =>
    adminFetch<{ success: boolean; admin: SaaSAdminUser }>('/admins', {
      method: 'POST',
      body: JSON.stringify(adminData),
    }),

  // Audit Logs
  getAuditLogs: async (action = '', targetType = '') => {
    const params = new URLSearchParams();
    if (action) params.set('action', action);
    if (targetType) params.set('targetType', targetType);
    return adminFetch<{ logs: SaaSAuditLog[] }>(`/audit-logs?${params.toString()}`);
  },

  // Settings
  getSettings: async () =>
    adminFetch<{ settings: SaaSSettings }>('/settings'),

  updateSettings: async (settings: Partial<SaaSSettings>) =>
    adminFetch<{ success: boolean; settings: SaaSSettings }>('/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  // Database & Storage Monitoring (Neon PostgreSQL)
  getStorageStats: async () =>
    adminFetch<{
      success: boolean;
      stats: {
        databaseEngine: string;
        connection: { connected: boolean; database?: string; latencyMs?: number };
        storage: {
          usedBytes: number;
          usedFormatted: string;
          neonQuotaBytes: number;
          neonQuotaMb: number;
          quotaUsedPercent: number;
          quotaRemainingFormatted: string;
        };
        counts: {
          customers: number;
          subscriptions: number;
          payments: number;
          auditLogs: number;
          plans: number;
        };
        tables: Array<{
          tableName: string;
          totalBytes: number;
          totalFormatted: string;
        }>;
        limits: {
          storageLimitMb: number;
          maxComputeUnits: number;
          autoSuspendMinutes: number;
          maxPooledConnections: number;
          pitrRetentionHours: number;
        };
      };
    }>('/system/storage-stats'),

  getDbHealth: async () =>
    adminFetch<{ success: boolean; health: { connected: boolean; database?: string; latencyMs?: number; error?: string } }>('/system/db-health'),

  pruneAuditLogs: async (retentionDays: number = 180) =>
    adminFetch<{ success: boolean; result: { deletedCount: number; retentionDays: number } }>('/system/prune-audit', {
      method: 'POST',
      body: JSON.stringify({ retentionDays }),
    }),

  runCompressionBenchmark: async () =>
    adminFetch<{
      success: boolean;
      benchmark: {
        originalSizeBytes: number;
        deflate: { compressedSizeBytes: number; savingsPercent: number; durationUs: number };
        gzip: { compressedSizeBytes: number; savingsPercent: number; durationUs: number };
        toastComparison: { toastStrategy: string; recommendation: string };
      };
    }>('/system/compression-benchmark', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
};

