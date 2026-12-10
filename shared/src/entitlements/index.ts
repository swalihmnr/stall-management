import { SignedEntitlement, EntitlementStatus } from '../types';
import { verifyRsaSha256Signature } from './rsaVerify';

export { verifyRsaSha256Signature } from './rsaVerify';

/**
 * Canonical payload string used for asymmetric RSA-2048 (RS256) license verification.
 * Matches subscription-server/src/services/licenseService.ts exactly.
 */
export function getCanonicalEntitlementString(entitlement: Omit<SignedEntitlement, 'signature'>): string {
  if (entitlement.alg === 'RS256' || entitlement.licenseKey) {
    return [
      entitlement.id,
      entitlement.licenseKey || '',
      entitlement.customerId,
      entitlement.shopId || '',
      entitlement.subscriptionId,
      entitlement.planId,
      entitlement.planSlug || '',
      entitlement.status,
      entitlement.features.slice().sort().join(','),
      entitlement.maxDevices,
      entitlement.issuedAt,
      entitlement.expiresAt,
      entitlement.gracePeriodExpiresAt,
      entitlement.offlineRefreshDeadline || '',
      entitlement.keyId || '',
    ].join('|');
  }

  return [
    entitlement.id,
    entitlement.customerId,
    entitlement.subscriptionId,
    entitlement.planId,
    entitlement.status,
    entitlement.features.slice().sort().join(','),
    entitlement.maxDevices,
    entitlement.issuedAt,
    entitlement.expiresAt,
    entitlement.gracePeriodExpiresAt,
  ].join('|');
}

export interface OfflineEntitlementVerificationResult {
  isValid: boolean;
  signatureValid: boolean;
  needsOnlineRefresh: boolean;
  status: EntitlementStatus;
  isReadOnly: boolean;
  isExpired: boolean;
  isGracePeriod: boolean;
  daysRemaining: number;
  message: string;
  canAccessFeature: (featureKey: string) => boolean;
}

/**
 * Essential Free Tier features — ALWAYS available offline with no login required,
 * and preserved even if a paid subscription expires, is suspended, or is revoked.
 */
export const FREE_TIER_FEATURES = [
  'basic_sales',
  'basic_expenses',
  'basic_stock',
  'basic_reports',
  'offline_storage',
  'expense_categories',
  'sales_counter',
  'stock_management',
  'expenses',
  'daily_briefing',
  'reports_basic',
];

/**
 * Verifies a cached entitlement payload completely offline using the backend's
 * RSA-2048 public key (when `alg === 'RS256'` and `publicKeyPem` is supplied) and applies
 * the offline expiry, grace-period, and revocation policy.
 *
 * Local business data (sales, expenses, stock) is NEVER locked or deleted.
 */
export function evaluateOfflineEntitlement(
  entitlement: SignedEntitlement | null | undefined,
  now: number = Date.now(),
  publicKeyPem?: string
): OfflineEntitlementVerificationResult {
  if (!entitlement) {
    return {
      isValid: true,
      signatureValid: true,
      needsOnlineRefresh: false,
      status: 'free_tier',
      isReadOnly: false,
      isExpired: false,
      isGracePeriod: false,
      daysRemaining: 99999,
      message: 'Running on Free Plan. Sales, expenses, stock, and standard reports are active offline.',
      canAccessFeature: (key: string) => FREE_TIER_FEATURES.includes(key),
    };
  }

  // Asymmetric cryptographic verification (RS256) whenever public key is available
  if (entitlement.alg === 'RS256' || publicKeyPem) {
    if (!publicKeyPem) {
      return {
        isValid: false,
        signatureValid: false,
        needsOnlineRefresh: true,
        status: 'free_tier',
        isReadOnly: false,
        isExpired: false,
        isGracePeriod: false,
        daysRemaining: 0,
        message: 'Public verification key missing. Running on Free Plan until online verification completes.',
        canAccessFeature: (key: string) => FREE_TIER_FEATURES.includes(key),
      };
    }

    const { signature, ...unsigned } = entitlement;
    const canonical = getCanonicalEntitlementString(unsigned);
    const sigOk = verifyRsaSha256Signature(canonical, signature, publicKeyPem);

    if (!sigOk) {
      return {
        isValid: false,
        signatureValid: false,
        needsOnlineRefresh: true,
        status: 'free_tier',
        isReadOnly: false,
        isExpired: true,
        isGracePeriod: false,
        daysRemaining: 0,
        message: 'Entitlement signature verification failed. Reverted safely to Free Plan; local shop data is intact.',
        canAccessFeature: (key: string) => FREE_TIER_FEATURES.includes(key),
      };
    }
  }

  // Revoked license -> paid features disabled; Free Tier local stall operations stay accessible
  if (entitlement.status === 'revoked') {
    return {
      isValid: false,
      signatureValid: true,
      needsOnlineRefresh: true,
      status: 'revoked',
      isReadOnly: false,
      isExpired: true,
      isGracePeriod: false,
      daysRemaining: 0,
      message: 'License has been revoked by administration. Reverted to Free Plan; existing local data is safe.',
      canAccessFeature: (key: string) => FREE_TIER_FEATURES.includes(key),
    };
  }

  // Suspended by admin -> paid features disabled; Free Tier local stall operations stay accessible
  if (entitlement.status === 'suspended') {
    return {
      isValid: false,
      signatureValid: true,
      needsOnlineRefresh: true,
      status: 'suspended',
      isReadOnly: false,
      isExpired: true,
      isGracePeriod: false,
      daysRemaining: 0,
      message: 'Subscription suspended by administration. Reverted to Free Plan; existing local data is safe.',
      canAccessFeature: (key: string) => FREE_TIER_FEATURES.includes(key),
    };
  }

  const expiresTime = new Date(entitlement.expiresAt).getTime();
  const graceExpiresTime = new Date(entitlement.gracePeriodExpiresAt).getTime();
  const refreshDeadline = entitlement.offlineRefreshDeadline
    ? new Date(entitlement.offlineRefreshDeadline).getTime()
    : expiresTime;

  const needsOnlineRefresh = now > refreshDeadline;
  const diffDays = Math.max(0, Math.ceil((expiresTime - now) / (1000 * 60 * 60 * 24)));

  // 1. Active Period
  if (now <= expiresTime && entitlement.status === 'active') {
    return {
      isValid: true,
      signatureValid: true,
      needsOnlineRefresh,
      status: 'active',
      isReadOnly: false,
      isExpired: false,
      isGracePeriod: false,
      daysRemaining: diffDays,
      message: `Active license on ${entitlement.planName} (${diffDays > 3650 ? 'Free Plan' : `${diffDays} days remaining`}).`,
      canAccessFeature: (key: string) =>
        FREE_TIER_FEATURES.includes(key) ||
        entitlement.features.includes(key) ||
        entitlement.features.includes('all'),
    };
  }

  // 2. Offline Grace Period
  if (now <= graceExpiresTime && entitlement.status !== 'expired') {
    const graceDaysLeft = Math.max(0, Math.ceil((graceExpiresTime - now) / (1000 * 60 * 60 * 24)));
    return {
      isValid: true,
      signatureValid: true,
      needsOnlineRefresh: true,
      status: 'grace_period',
      isReadOnly: false,
      isExpired: true,
      isGracePeriod: true,
      daysRemaining: 0,
      message: `Subscription expired. Grace period active (${graceDaysLeft} days remaining). Please renew.`,
      canAccessFeature: (key: string) =>
        FREE_TIER_FEATURES.includes(key) ||
        entitlement.features.includes(key) ||
        entitlement.features.includes('all'),
    };
  }

  // 3. Grace Period Expired -> Safe Free Tier Fallback (Local stall records never locked!)
  return {
    isValid: true,
    signatureValid: true,
    needsOnlineRefresh: true,
    status: 'expired',
    isReadOnly: false,
    isExpired: true,
    isGracePeriod: false,
    daysRemaining: 0,
    message: 'Paid subscription expired. Reverted to Free Plan (daily sales, expenses, and stock remain active offline).',
    canAccessFeature: (key: string) => FREE_TIER_FEATURES.includes(key),
  };
}
