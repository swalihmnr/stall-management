import { SignedEntitlement, EntitlementStatus } from '../types';

/**
 * Creates canonical string representation of entitlement for signature verification.
 */
export function getCanonicalEntitlementString(entitlement: Omit<SignedEntitlement, 'signature'>): string {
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
  status: EntitlementStatus;
  isReadOnly: boolean;
  isExpired: boolean;
  isGracePeriod: boolean;
  daysRemaining: number;
  message: string;
  canAccessFeature: (featureKey: string) => boolean;
}

/**
 * Validates a signed entitlement locally on the device (Web or React Native)
 * without requiring any internet connection.
 *
 * Enforces business rule: If expired, local customer business records (sales,
 * expenses, stock) are NEVER locked or deleted; customer enters read-only mode.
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

export function evaluateOfflineEntitlement(
  entitlement: SignedEntitlement | null | undefined,
  now: number = Date.now()
): OfflineEntitlementVerificationResult {
  if (!entitlement) {
    return {
      isValid: true,
      status: 'free_tier',
      isReadOnly: false,
      isExpired: false,
      isGracePeriod: false,
      daysRemaining: 99999,
      message: 'Running on Free Plan. Sales, expenses, stock, and standard reports are active offline.',
      canAccessFeature: (key: string) => FREE_TIER_FEATURES.includes(key),
    };
  }

  // Suspended by admin
  if (entitlement.status === 'suspended') {
    return {
      isValid: false,
      status: 'suspended',
      isReadOnly: true,
      isExpired: true,
      isGracePeriod: false,
      daysRemaining: 0,
      message: 'Account has been suspended by administration. Existing local data is safe.',
      canAccessFeature: () => false,
    };
  }

  const expiresTime = new Date(entitlement.expiresAt).getTime();
  const graceExpiresTime = new Date(entitlement.gracePeriodExpiresAt).getTime();
  const diffDays = Math.max(0, Math.ceil((expiresTime - now) / (1000 * 60 * 60 * 24)));

  // 1. Active Period
  if (now <= expiresTime) {
    return {
      isValid: true,
      status: 'active',
      isReadOnly: false,
      isExpired: false,
      isGracePeriod: false,
      daysRemaining: diffDays,
      message: `Active subscription on ${entitlement.planName} (${diffDays} days remaining).`,
      canAccessFeature: (key: string) => entitlement.features.includes(key) || entitlement.features.includes('all'),
    };
  }

  // 2. Offline Grace Period (Subscription expired online, but grace window allows full local access)
  if (now <= graceExpiresTime) {
    const graceDaysLeft = Math.max(0, Math.ceil((graceExpiresTime - now) / (1000 * 60 * 60 * 24)));
    return {
      isValid: true,
      status: 'grace_period',
      isReadOnly: false,
      isExpired: true,
      isGracePeriod: true,
      daysRemaining: 0,
      message: `Subscription expired. Grace period active (${graceDaysLeft} days remaining). Please renew.`,
      canAccessFeature: (key: string) => entitlement.features.includes(key) || entitlement.features.includes('all'),
    };
  }

  // 3. Grace Period Expired -> Safe Free Tier Fallback (Local stall records never locked!)
  return {
    isValid: true,
    status: 'expired',
    isReadOnly: false,
    isExpired: true,
    isGracePeriod: false,
    daysRemaining: 0,
    message: 'Paid subscription expired. Reverted to Free Plan (daily sales, expenses, and stock remain active offline).',
    canAccessFeature: (key: string) => FREE_TIER_FEATURES.includes(key),
  };
}

