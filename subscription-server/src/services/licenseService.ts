import crypto from 'crypto';
import { Types } from 'mongoose';
import {
  LicenseModel,
  ILicense,
  ISubscription,
  IPlan,
  UserModel,
  ShopModel,
  SubscriptionModel,
  PlanModel,
  PlatformSettingModel,
} from '../models/index.js';
import { signCanonicalPayload, verifyCanonicalSignature, getSigningKeys } from '../config/crypto.js';
import { HttpError } from '../middleware/errorHandler.js';

export interface SignedLicenseEntitlement {
  id: string;
  licenseKey: string;
  customerId: string;
  customerEmail: string;
  shopId: string;
  businessName: string;
  subscriptionId: string;
  planId: string;
  planSlug: string;
  planName: string;
  status: 'active' | 'grace_period' | 'suspended' | 'revoked' | 'expired' | 'free_tier';
  features: string[];
  maxDevices: number;
  issuedAt: string;
  expiresAt: string;
  gracePeriodExpiresAt: string;
  offlineRefreshDeadline: string;
  alg: 'RS256';
  keyId: string;
  signature: string;
}

export function buildCanonicalEntitlementString(
  data: Omit<SignedLicenseEntitlement, 'signature'>
): string {
  return [
    data.id,
    data.licenseKey,
    data.customerId,
    data.shopId,
    data.subscriptionId,
    data.planId,
    data.planSlug,
    data.status,
    data.features.slice().sort().join(','),
    data.maxDevices,
    data.issuedAt,
    data.expiresAt,
    data.gracePeriodExpiresAt,
    data.offlineRefreshDeadline,
    data.keyId,
  ].join('|');
}

function generateLicenseKey(): string {
  const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `CS-${seg()}-${seg()}-${seg()}-${seg()}`;
}

function mapSubscriptionStatusToLicenseStatus(
  subStatus: string,
  existingRevoked: boolean
): 'active' | 'suspended' | 'expired' | 'revoked' {
  if (existingRevoked) return 'revoked';
  if (subStatus === 'suspended') return 'suspended';
  if (subStatus === 'expired' || subStatus === 'cancelled' || subStatus === 'rejected') {
    return 'expired';
  }
  return 'active';
}

/**
 * Issues or updates the single persistent License document for a shop and signs an asymmetric
 * offline-verifiable entitlement payload. Private signing key never leaves backend.
 */
export async function issueShopLicense(params: {
  userId: Types.ObjectId | string;
  shopId: Types.ObjectId | string;
  subscription: ISubscription;
  plan: IPlan;
  preserveRevoked?: boolean;
}): Promise<{ license: ILicense; entitlement: SignedLicenseEntitlement }> {
  const uid = new Types.ObjectId(String(params.userId));
  const sid = new Types.ObjectId(String(params.shopId));

  const settings = await PlatformSettingModel.findOne({ singletonKey: 'default' });
  const offlineRefreshDays = settings?.offlineRefreshDays || 7;

  const existing = await LicenseModel.findOne({ shopId: sid });
  const isRevoked = Boolean(params.preserveRevoked && existing?.status === 'revoked');
  const licenseStatus = mapSubscriptionStatusToLicenseStatus(params.subscription.status, isRevoked);

  const now = new Date();
  const offlineRefreshDeadline = new Date(
    Math.min(
      params.subscription.gracePeriodEnd.getTime(),
      now.getTime() + offlineRefreshDays * 86400 * 1000
    )
  );

  const keyId = getSigningKeys().keyId;

  let license: ILicense;
  if (existing) {
    existing.userId = uid;
    existing.subscriptionId = params.subscription._id;
    existing.planId = params.plan._id;
    existing.planSlug = params.plan.slug;
    existing.planName = params.plan.name;
    existing.status = licenseStatus;
    existing.maxDevices = params.plan.deviceLimit;
    existing.features = params.plan.features;
    existing.issuedAt = now;
    existing.expiresAt = params.subscription.currentPeriodEnd;
    existing.gracePeriodExpiresAt = params.subscription.gracePeriodEnd;
    existing.offlineRefreshDeadline = offlineRefreshDeadline;
    existing.keyId = keyId;
    if (!isRevoked) {
      existing.revokedAt = null;
      existing.revocationReason = null;
    }
    license = await existing.save();
  } else {
    license = await LicenseModel.create({
      licenseKey: generateLicenseKey(),
      userId: uid,
      shopId: sid,
      subscriptionId: params.subscription._id,
      planId: params.plan._id,
      planSlug: params.plan.slug,
      planName: params.plan.name,
      status: licenseStatus,
      maxDevices: params.plan.deviceLimit,
      features: params.plan.features,
      issuedAt: now,
      expiresAt: params.subscription.currentPeriodEnd,
      gracePeriodExpiresAt: params.subscription.gracePeriodEnd,
      offlineRefreshDeadline,
      keyId,
    });
  }

  const [user, shop] = await Promise.all([UserModel.findById(uid), ShopModel.findById(sid)]);

  let entStatus: SignedLicenseEntitlement['status'] = 'active';
  if (user?.accountStatus === 'suspended' || user?.accountStatus === 'deleted') entStatus = 'suspended';
  else if (license.status === 'revoked') entStatus = 'revoked';
  else if (license.status === 'suspended') entStatus = 'suspended';
  else if (license.status === 'expired') entStatus = 'expired';
  else if (params.subscription.status === 'past_due') entStatus = 'grace_period';

  const unsignedPayload: Omit<SignedLicenseEntitlement, 'signature'> = {
    id: license._id.toString(),
    licenseKey: license.licenseKey,
    customerId: uid.toString(),
    customerEmail: user?.email || '',
    shopId: sid.toString(),
    businessName: shop?.name || '',
    subscriptionId: params.subscription._id.toString(),
    planId: params.plan._id.toString(),
    planSlug: params.plan.slug,
    planName: params.plan.name,
    status: entStatus,
    features: license.features,
    maxDevices: license.maxDevices,
    issuedAt: license.issuedAt.toISOString(),
    expiresAt: license.expiresAt.toISOString(),
    gracePeriodExpiresAt: license.gracePeriodExpiresAt.toISOString(),
    offlineRefreshDeadline: license.offlineRefreshDeadline.toISOString(),
    alg: 'RS256',
    keyId,
  };

  const canonical = buildCanonicalEntitlementString(unsignedPayload);
  const { signature } = signCanonicalPayload(canonical);

  const entitlement: SignedLicenseEntitlement = {
    ...unsignedPayload,
    signature,
  };

  license.lastSignedToken = JSON.stringify(entitlement);
  await license.save();

  return { license, entitlement };
}

export async function getFreshShopEntitlement(shopId: string): Promise<{
  license: ILicense;
  entitlement: SignedLicenseEntitlement;
}> {
  const shop = await ShopModel.findById(shopId);
  if (!shop) throw new HttpError(404, 'Shop not found', 'SHOP_NOT_FOUND');

  const sub = await SubscriptionModel.findOne({ shopId: shop._id });
  if (!sub) throw new HttpError(404, 'Subscription not found for shop', 'SUBSCRIPTION_NOT_FOUND');

  const plan = await PlanModel.findById(sub.planId);
  if (!plan) throw new HttpError(404, 'Plan not found', 'PLAN_NOT_FOUND');

  return issueShopLicense({
    userId: shop.ownerId,
    shopId: shop._id,
    subscription: sub,
    plan,
    preserveRevoked: true,
  });
}

export async function revokeLicense(
  licenseId: string,
  reason: string
): Promise<ILicense> {
  if (!reason || reason.trim().length < 5) {
    throw new HttpError(400, 'Revocation reason must be at least 5 characters', 'INVALID_REASON');
  }
  const license = await LicenseModel.findById(licenseId);
  if (!license) throw new HttpError(404, 'License not found', 'LICENSE_NOT_FOUND');

  license.status = 'revoked';
  license.revokedAt = new Date();
  license.revocationReason = reason.trim();
  await license.save();
  return license;
}

export async function reinstateLicense(licenseId: string): Promise<ILicense> {
  const license = await LicenseModel.findById(licenseId);
  if (!license) throw new HttpError(404, 'License not found', 'LICENSE_NOT_FOUND');

  license.status = 'active';
  license.revokedAt = null;
  license.revocationReason = null;
  await license.save();
  return license;
}

export function verifyEntitlementLocallyOnServer(entitlement: SignedLicenseEntitlement): boolean {
  const { signature, ...rest } = entitlement;
  const canonical = buildCanonicalEntitlementString(rest);
  return verifyCanonicalSignature(canonical, signature);
}

