import crypto from 'crypto';

const ENTITLEMENT_SECRET = process.env.ENTITLEMENT_SECRET || 'chicken_stall_entitlement_secret_key_2026';

/**
 * Creates canonical string representation of entitlement for cryptographic signature.
 */
function createCanonicalString(data) {
  const sortedFeatures = Array.isArray(data.features) ? data.features.slice().sort().join(',') : '';
  return [
    data.id,
    data.customerId,
    data.subscriptionId,
    data.planId,
    data.status,
    sortedFeatures,
    data.maxDevices,
    data.issuedAt,
    data.expiresAt,
    data.gracePeriodExpiresAt,
  ].join('|');
}

/**
 * Generates an HMAC-SHA256 cryptographically signed entitlement
 * that can be verified completely offline on Web or Native Mobile.
 */
export function issueSignedEntitlement({
  customerId,
  customerEmail,
  businessName = '',
  subscriptionId,
  planId,
  planName,
  status = 'active',
  features = [],
  maxDevices = 1,
  currentPeriodEnd,
  graceDays = 7,
}) {
  const now = new Date();
  const issuedAt = now.toISOString();

  // Expiry matches subscription period end (or 24h min if test)
  const expiresAt = currentPeriodEnd || new Date(now.getTime() + 14 * 86400000).toISOString();
  const gracePeriodExpiresAt = new Date(new Date(expiresAt).getTime() + graceDays * 86400000).toISOString();

  const id = `ent_${crypto.randomBytes(8).toString('hex')}`;

  const payload = {
    id,
    customerId,
    customerEmail,
    businessName,
    subscriptionId,
    planId,
    planName,
    status,
    features,
    maxDevices,
    issuedAt,
    expiresAt,
    gracePeriodExpiresAt,
  };

  const canonical = createCanonicalString(payload);
  const signature = crypto.createHmac('sha256', ENTITLEMENT_SECRET).update(canonical).digest('hex');

  return {
    ...payload,
    signature,
  };
}

/**
 * Verifies the cryptographic signature of an entitlement token.
 */
export function verifyEntitlementSignature(entitlement) {
  if (!entitlement || !entitlement.signature) return false;
  const canonical = createCanonicalString(entitlement);
  const expectedSignature = crypto.createHmac('sha256', ENTITLEMENT_SECRET).update(canonical).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(entitlement.signature), Buffer.from(expectedSignature));
}

