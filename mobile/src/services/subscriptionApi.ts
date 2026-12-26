import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { getSubscriptionApiUrl } from './apiConfig';
import { getSetting, setSetting } from '../database/settingsRepo';
import type { SignedEntitlement, ShopProfile, ShopDeviceInfo } from '../../../shared/src/types';

export const SECURE_KEY_ACCESS_TOKEN = 'cs_sub_access_token';
export const SECURE_KEY_REFRESH_TOKEN = 'cs_sub_refresh_token';
export const SECURE_KEY_DEVICE_CRED = 'cs_sub_device_credential';
export const SECURE_KEY_PUBLIC_KEY = 'cs_sub_public_key_pem';

export const SETTING_KEY_ENTITLEMENT = 'saas_cached_entitlement';
export const SETTING_KEY_CUSTOMER_INFO = 'customer_account_info';
export const SETTING_KEY_ACTIVE_SHOP_ID = 'saas_active_shop_id';
export const SETTING_KEY_DEVICE_ID = 'saas_device_id';
export const SETTING_KEY_BLOCKED_REASON = 'saas_account_blocked_reason';

type MobileBlockedListener = (reason: string | null) => void;
const mobileBlockedListeners = new Set<MobileBlockedListener>();

export function subscribeMobileSessionBlocked(listener: MobileBlockedListener): () => void {
  mobileBlockedListeners.add(listener);
  return () => mobileBlockedListeners.delete(listener);
}

export async function notifyMobileSessionBlocked(reason: string | null): Promise<void> {
  try {
    if (reason) {
      await Promise.all([
        setSetting(SETTING_KEY_BLOCKED_REASON, reason),
        deleteSecureItem(SECURE_KEY_ACCESS_TOKEN),
        deleteSecureItem(SECURE_KEY_REFRESH_TOKEN),
      ]);
    } else {
      await setSetting(SETTING_KEY_BLOCKED_REASON, '');
    }
  } catch {}
  mobileBlockedListeners.forEach((fn) => {
    try {
      fn(reason);
    } catch {}
  });
}

export async function getOrCreateMobileDeviceId(): Promise<string> {
  let id = await getSetting(SETTING_KEY_DEVICE_ID, '');
  if (!id) {
    id = `mob_${Platform.OS}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    await setSetting(SETTING_KEY_DEVICE_ID, id);
  }
  return id;
}

export async function getSecureItem(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value);
  } catch (err) {
    console.warn(`[SecureStore] Failed to save ${key}:`, err);
  }
}

export async function deleteSecureItem(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {}
}

async function refreshMobileAccessToken(baseUrl: string): Promise<string | null> {
  const refreshToken = await getSecureItem(SECURE_KEY_REFRESH_TOKEN);
  if (!refreshToken) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    const res = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      await deleteSecureItem(SECURE_KEY_ACCESS_TOKEN);
      await deleteSecureItem(SECURE_KEY_REFRESH_TOKEN);
      return null;
    }

    const data = await res.json();
    if (data?.tokens?.accessToken) {
      await setSecureItem(SECURE_KEY_ACCESS_TOKEN, data.tokens.accessToken);
      await setSecureItem(SECURE_KEY_REFRESH_TOKEN, data.tokens.refreshToken);
      if (data.user) {
        await setSetting(SETTING_KEY_CUSTOMER_INFO, JSON.stringify(data.user));
      }
      return data.tokens.accessToken;
    }
    return null;
  } catch {
    return null;
  }
}

export async function mobileV1Fetch<T>(
  path: string,
  options: RequestInit = {},
  requireAuth = true
): Promise<T> {
  const baseUrl = await getSubscriptionApiUrl();

  const doFetch = async (token: string | null) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const res = await fetch(`${baseUrl}/api/v1${path}`, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers as Record<string, string>),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  };

  let token = requireAuth ? await getSecureItem(SECURE_KEY_ACCESS_TOKEN) : null;
  let res = await doFetch(token);

  if (requireAuth && res.status === 401) {
    const renewed = await refreshMobileAccessToken(baseUrl);
    if (renewed) {
      res = await doFetch(renewed);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = data?.code;
    if (code === 'ACCOUNT_SUSPENDED' || code === 'ACCOUNT_NOT_FOUND') {
      await notifyMobileSessionBlocked(
        data?.error || 'Your account has been suspended or deactivated by administration.'
      );
    } else if (requireAuth && res.status === 401) {
      await notifyMobileSessionBlocked('Your session expired or was revoked. Please sign in again.');
    }
    throw new Error(data?.error || `Server error (${res.status})`);
  }
  return data as T;
}

export interface MobilePlan {
  _id: string;
  slug: string;
  name: string;
  description: string;
  pricing: { monthly: number; yearly: number; currency: string };
  trialDays: number;
  features: string[];
  deviceLimit: number;
}

export interface MobileShopWithSub {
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

export const mobileSubscriptionApi = {
  getPlans: () => mobileV1Fetch<{ plans: MobilePlan[] }>('/plans', { method: 'GET' }, false),
  getPublicKey: () =>
    mobileV1Fetch<{ keyId: string; alg: string; publicKeyPem: string }>('/licenses/public-key', { method: 'GET' }, false),

  register: (payload: { name: string; email: string; password: string; phone?: string; shopName: string }) =>
    mobileV1Fetch<any>('/auth/register', { method: 'POST', body: JSON.stringify(payload) }, false),

  login: (payload: { email: string; password: string; deviceIdentifier?: string }) =>
    mobileV1Fetch<any>('/auth/login', { method: 'POST', body: JSON.stringify(payload) }, false),

  getAuthProviders: () =>
    mobileV1Fetch<{
      googleEnabled: boolean;
      googleWebClientId: string | null;
      googleAndroidClientId: string | null;
    }>(
      '/auth/providers',
      { method: 'GET' },
      false
    ),

  loginWithGoogle: (payload: {
    idToken?: string;
    accessToken?: string;
    shopName?: string;
    deviceIdentifier?: string;
  }) => mobileV1Fetch<any>('/auth/google', { method: 'POST', body: JSON.stringify(payload) }, false),

  logout: async () => {
    const refreshToken = await getSecureItem(SECURE_KEY_REFRESH_TOKEN);
    await mobileV1Fetch('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }, false).catch(() => {});
  },

  getMe: () => mobileV1Fetch<{ user: any }>('/auth/me'),
  requestOtp: () =>
    mobileV1Fetch<{ success: boolean; message: string; devOtp?: string }>('/auth/verify-email/request-otp', {
      method: 'POST',
    }),
  confirmOtp: (otp: string) =>
    mobileV1Fetch<{ success: boolean; verificationStatus: string }>('/auth/verify-email/confirm-otp', {
      method: 'POST',
      body: JSON.stringify({ otp }),
    }),

  getShops: () => mobileV1Fetch<{ shops: MobileShopWithSub[] }>('/shops'),
  createShop: (payload: { name: string; address?: { city?: string } }) =>
    mobileV1Fetch<{ shop: ShopProfile }>('/shops', { method: 'POST', body: JSON.stringify(payload) }),

  getShopEntitlement: (shopId: string, deviceIdentifier?: string) =>
    mobileV1Fetch<{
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

  activateDevice: (payload: {
    shopId: string;
    deviceIdentifier: string;
    deviceName: string;
    platform: 'android' | 'ios';
  }) =>
    mobileV1Fetch<{ device: ShopDeviceInfo; deviceCredential: string | null; activeCount: number; maxDevices: number }>(
      '/devices/activate',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  getShopDevices: (shopId: string) => mobileV1Fetch<{ devices: ShopDeviceInfo[] }>(`/devices/shop/${shopId}`),
  deactivateDevice: (deviceId: string) =>
    mobileV1Fetch(`/devices/${deviceId}/deactivate`, { method: 'POST', body: JSON.stringify({ reason: 'Deactivated on mobile' }) }),

  submitManualPayment: (payload: {
    shopId: string;
    planId: string;
    billingInterval: 'monthly' | 'yearly';
    transactionReference: string;
    method: 'upi_manual' | 'manual_bank_transfer' | 'cash';
    proofNote?: string;
    couponCode?: string;
    idempotencyKey: string;
  }) =>
    mobileV1Fetch<{ payment: any; subscription: any }>('/payments/manual-submit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPaymentHistory: (shopId?: string) =>
    mobileV1Fetch<{ payments: any[] }>(`/payments/history${shopId ? `?shopId=${shopId}` : ''}`),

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
    mobileV1Fetch<{ success: boolean; emailSent: boolean; recipient?: string; message: string }>(
      '/users/email-backup',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
};

export async function syncMobileSessionAndLicense(): Promise<{
  ok: boolean;
  entitlement?: SignedEntitlement;
  blockedReason?: string;
}> {
  const token = await getSecureItem(SECURE_KEY_ACCESS_TOKEN);
  if (!token) return { ok: false };

  try {
    const [meRes, shopsRes] = await Promise.all([
      mobileSubscriptionApi.getMe(),
      mobileSubscriptionApi.getShops(),
    ]);

    if (meRes.user) {
      await setSetting(SETTING_KEY_CUSTOMER_INFO, JSON.stringify(meRes.user));
      if (meRes.user.accountStatus === 'suspended' || meRes.user.accountStatus === 'deleted') {
        const msg = 'Your account has been suspended by administration.';
        await notifyMobileSessionBlocked(msg);
        return { ok: false, blockedReason: msg };
      }
    }

    const list = shopsRes.shops || [];
    const savedShopId = await getSetting(SETTING_KEY_ACTIVE_SHOP_ID, '');
    const resolvedShopId =
      list.find((s) => s.shop._id === savedShopId)?.shop._id || list[0]?.shop._id || '';

    if (resolvedShopId) {
      await setSetting(SETTING_KEY_ACTIVE_SHOP_ID, resolvedShopId);
      const deviceId = await getOrCreateMobileDeviceId();
      const entRes = await mobileSubscriptionApi.getShopEntitlement(resolvedShopId, deviceId);
      if (entRes.publicKeyPem) {
        await setSecureItem(SECURE_KEY_PUBLIC_KEY, entRes.publicKeyPem);
      }
      if (entRes.entitlement) {
        await setSetting(SETTING_KEY_ENTITLEMENT, JSON.stringify(entRes.entitlement));
      }
      if (entRes.deviceDeactivated) {
        await deleteSecureItem(SECURE_KEY_DEVICE_CRED);
        const msg = 'This device was deactivated by your administrator. Please sign in again to re-activate.';
        await notifyMobileSessionBlocked(msg);
        return { ok: false, blockedReason: msg, entitlement: entRes.entitlement };
      }
      return { ok: true, entitlement: entRes.entitlement };
    }

    return { ok: true };
  } catch (err: any) {
    return { ok: false, blockedReason: err?.message };
  }
}

