import type { SignedEntitlement, ShopProfile, ShopDeviceInfo } from '../../shared/src/types';

export const LS_ENTITLEMENT_KEY = 'chicken_stall_cached_entitlement';
export const LS_PUBLIC_KEY = 'chicken_stall_license_public_key';
export const LS_ACCESS_TOKEN_KEY = 'chicken_stall_customer_token';
export const LS_REFRESH_TOKEN_KEY = 'chicken_stall_customer_refresh_token';
export const LS_CUSTOMER_INFO_KEY = 'chicken_stall_customer_info';
export const LS_ACTIVE_SHOP_KEY = 'chicken_stall_active_shop_id';
export const LS_DEVICE_ID_KEY = 'chicken_stall_web_device_id';
export const LS_DEVICE_CRED_KEY = 'chicken_stall_web_device_cred';
export const LS_ACCOUNT_BLOCKED_KEY = 'chicken_stall_account_blocked_reason';

type BlockedListener = (reason: string | null) => void;
const blockedListeners = new Set<BlockedListener>();

export function subscribeSessionBlocked(listener: BlockedListener): () => void {
  blockedListeners.add(listener);
  return () => blockedListeners.delete(listener);
}

export function notifySessionBlocked(reason: string | null): void {
  try {
    if (reason) {
      localStorage.setItem(LS_ACCOUNT_BLOCKED_KEY, reason);
      localStorage.removeItem(LS_ACCESS_TOKEN_KEY);
      localStorage.removeItem(LS_REFRESH_TOKEN_KEY);
    } else {
      localStorage.removeItem(LS_ACCOUNT_BLOCKED_KEY);
    }
  } catch {}
  blockedListeners.forEach((fn) => {
    try {
      fn(reason);
    } catch {}
  });
}

export const DEFAULT_PRODUCTION_SUBSCRIPTION_URL =
  'https://chicken-stall-license-server.onrender.com';

export function getSubscriptionBaseUrl(): string {
  const configured = (import.meta as any).env?.VITE_SUBSCRIPTION_API_URL || '';
  if (String(configured).trim()) {
    return String(configured).trim().replace(/\/$/, '');
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') {
      return DEFAULT_PRODUCTION_SUBSCRIPTION_URL;
    }
  }
  return '';
}

export function getOrCreateWebDeviceId(): string {
  let id = localStorage.getItem(LS_DEVICE_ID_KEY);
  if (!id) {
    id = `web_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(LS_DEVICE_ID_KEY, id);
  }
  return id;
}

export function getStoredPublicKey(): string {
  return (
    localStorage.getItem(LS_PUBLIC_KEY) ||
    String((import.meta as any).env?.VITE_LICENSE_PUBLIC_KEY || '').replace(/\\n/g, '\n')
  );
}

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = localStorage.getItem(LS_REFRESH_TOKEN_KEY);
  if (!refreshToken) return null;

  try {
    const res = await fetch(`${getSubscriptionBaseUrl()}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      localStorage.removeItem(LS_ACCESS_TOKEN_KEY);
      localStorage.removeItem(LS_REFRESH_TOKEN_KEY);
      return null;
    }
    const data = await res.json();
    if (data?.tokens?.accessToken) {
      localStorage.setItem(LS_ACCESS_TOKEN_KEY, data.tokens.accessToken);
      localStorage.setItem(LS_REFRESH_TOKEN_KEY, data.tokens.refreshToken);
      if (data.user) localStorage.setItem(LS_CUSTOMER_INFO_KEY, JSON.stringify(data.user));
      return data.tokens.accessToken;
    }
    return null;
  } catch {
    return null;
  }
}

export async function v1Fetch<T>(
  path: string,
  options: RequestInit = {},
  requireAuth = true
): Promise<T> {
  const base = getSubscriptionBaseUrl();
  const buildHeaders = (token: string | null): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  let token = requireAuth ? localStorage.getItem(LS_ACCESS_TOKEN_KEY) : null;
  let res = await fetch(`${base}/api/v1${path}`, { ...options, headers: buildHeaders(token) });

  if (requireAuth && res.status === 401) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      token = newToken;
      res = await fetch(`${base}/api/v1${path}`, { ...options, headers: buildHeaders(token) });
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = data?.code;
    if (code === 'ACCOUNT_SUSPENDED' || code === 'ACCOUNT_NOT_FOUND') {
      notifySessionBlocked(
        data?.error || 'Your account has been suspended or deactivated by administration.'
      );
    } else if (requireAuth && res.status === 401) {
      // Refresh already failed and session was cleared -> force re-auth
      localStorage.removeItem(LS_ACCESS_TOKEN_KEY);
      localStorage.removeItem(LS_REFRESH_TOKEN_KEY);
      notifySessionBlocked('Your session expired or was revoked. Please sign in again.');
    }
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface ApiPlan {
  _id: string;
  slug: string;
  name: string;
  description: string;
  pricing: { monthly: number; yearly: number; currency: string };
  trialDays: number;
  features: string[];
  deviceLimit: number;
  isDefaultFree?: boolean;
}

export interface ShopWithSub {
  shop: ShopProfile;
  subscription: {
    _id: string;
    planId: string;
    planSlug: string;
    planName: string;
    status: string;
    billingInterval: string;
    amount: number;
    currentPeriodEnd: string;
    gracePeriodEnd: string;
  } | null;
}

export const subscriptionApi = {
  getPlans: () => v1Fetch<{ plans: ApiPlan[] }>('/plans', { method: 'GET' }, false),
  getPublicKey: () =>
    v1Fetch<{ keyId: string; alg: string; publicKeyPem: string }>('/licenses/public-key', { method: 'GET' }, false),

  register: (payload: { name: string; email: string; password: string; phone?: string; shopName: string }) =>
    v1Fetch<any>('/auth/register', { method: 'POST', body: JSON.stringify(payload) }, false),

  login: (payload: { email: string; password: string; deviceIdentifier?: string }) =>
    v1Fetch<any>('/auth/login', { method: 'POST', body: JSON.stringify(payload) }, false),

  getAuthProviders: () =>
    v1Fetch<{ googleEnabled: boolean; googleWebClientId: string | null }>('/auth/providers', { method: 'GET' }, false),

  loginWithGoogle: (payload: { idToken?: string; accessToken?: string; shopName?: string; deviceIdentifier?: string }) =>
    v1Fetch<any>('/auth/google', { method: 'POST', body: JSON.stringify(payload) }, false),

  logout: () => {
    const refreshToken = localStorage.getItem(LS_REFRESH_TOKEN_KEY);
    return v1Fetch('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }, false).catch(() => {});
  },

  getMe: () => v1Fetch<{ user: any }>('/auth/me'),
  requestOtp: () => v1Fetch<{ success: boolean; message: string; devOtp?: string }>('/auth/verify-email/request-otp', { method: 'POST' }),
  confirmOtp: (otp: string) =>
    v1Fetch<{ success: boolean; verificationStatus: string }>('/auth/verify-email/confirm-otp', {
      method: 'POST',
      body: JSON.stringify({ otp }),
    }),

  getShops: () => v1Fetch<{ shops: ShopWithSub[] }>('/shops'),
  createShop: (payload: { name: string; contactPhone?: string; address?: { city?: string } }) =>
    v1Fetch<{ shop: ShopProfile; subscription: any; entitlement: SignedEntitlement }>('/shops', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getShopEntitlement: (shopId: string, deviceIdentifier?: string) =>
    v1Fetch<{
      license: any;
      entitlement: SignedEntitlement;
      publicKeyPem: string;
      deviceStatus?: string;
      deviceDeactivated?: boolean;
    }>(
      `/licenses/shop/${shopId}/entitlement${
        deviceIdentifier ? `?deviceIdentifier=${encodeURIComponent(deviceIdentifier)}` : ''
      }`
    ),

  activateDevice: (payload: { shopId: string; deviceIdentifier: string; deviceName: string; platform: 'web' }) =>
    v1Fetch<{ device: ShopDeviceInfo; deviceCredential: string | null; activeCount: number; maxDevices: number }>(
      '/devices/activate',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  getShopDevices: (shopId: string) => v1Fetch<{ devices: ShopDeviceInfo[] }>(`/devices/shop/${shopId}`),
  deactivateDevice: (deviceId: string) =>
    v1Fetch(`/devices/${deviceId}/deactivate`, { method: 'POST', body: JSON.stringify({ reason: 'Deactivated by owner' }) }),

  submitManualPayment: (payload: {
    shopId: string;
    planId: string;
    billingInterval: 'monthly' | 'yearly';
    transactionReference: string;
    method: 'upi_manual' | 'manual_bank_transfer' | 'cash';
    proofNote?: string;
    couponCode?: string;
    idempotencyKey: string;
  }) => v1Fetch<{ payment: any; subscription: any }>('/payments/manual-submit', { method: 'POST', body: JSON.stringify(payload) }),

  getPaymentHistory: (shopId?: string) =>
    v1Fetch<{ payments: any[] }>(`/payments/history${shopId ? `?shopId=${shopId}` : ''}`),

  sendEmailBackup: (body: {
    recipientEmail?: string;
    folder?: string;
    isAuto?: boolean;
    payload: {
      sales: any[];
      expenses: any[];
      stock: any[];
      settings?: Record<string, unknown>;
      lastUpdated?: number;
    };
  }) =>
    v1Fetch<{ success: boolean; emailSent: boolean; recipient?: string; message: string }>(
      '/users/email-backup',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
};

export async function syncCustomerSessionAndLicense(): Promise<{
  ok: boolean;
  entitlement?: SignedEntitlement;
  blockedReason?: string;
}> {
  const token = localStorage.getItem(LS_ACCESS_TOKEN_KEY);
  if (!token) return { ok: false };

  try {
    const [meRes, shopsRes] = await Promise.all([
      subscriptionApi.getMe(),
      subscriptionApi.getShops(),
    ]);

    if (meRes.user) {
      localStorage.setItem(LS_CUSTOMER_INFO_KEY, JSON.stringify(meRes.user));
      if (meRes.user.accountStatus === 'suspended' || meRes.user.accountStatus === 'deleted') {
        const msg = 'Your account has been suspended by administration.';
        notifySessionBlocked(msg);
        return { ok: false, blockedReason: msg };
      }
    }

    const list = shopsRes.shops || [];
    const savedShopId = localStorage.getItem(LS_ACTIVE_SHOP_KEY) || '';
    const resolvedShopId =
      list.find((s) => s.shop._id === savedShopId)?.shop._id || list[0]?.shop._id || '';

    if (resolvedShopId) {
      localStorage.setItem(LS_ACTIVE_SHOP_KEY, resolvedShopId);
      const deviceId = getOrCreateWebDeviceId();
      const entRes = await subscriptionApi.getShopEntitlement(resolvedShopId, deviceId);
      if (entRes.publicKeyPem) {
        localStorage.setItem(LS_PUBLIC_KEY, entRes.publicKeyPem);
      }
      if (entRes.entitlement) {
        localStorage.setItem(LS_ENTITLEMENT_KEY, JSON.stringify(entRes.entitlement));
      }
      if (entRes.deviceDeactivated) {
        localStorage.removeItem(LS_DEVICE_CRED_KEY);
        const msg = 'This browser/device was deactivated by your administrator. Please sign in again to re-activate.';
        notifySessionBlocked(msg);
        return { ok: false, blockedReason: msg, entitlement: entRes.entitlement };
      }
      return { ok: true, entitlement: entRes.entitlement };
    }

    return { ok: true };
  } catch (err: any) {
    return { ok: false, blockedReason: err?.message };
  }
}

