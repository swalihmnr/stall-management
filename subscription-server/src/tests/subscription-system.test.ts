import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, ChildProcess } from 'node:child_process';
import http from 'node:http';

// Configure test secrets before importing app modules
process.env.NODE_ENV = 'test';
process.env.RAZORPAY_KEY_ID = 'rzp_test_unit_key';
process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_123456';
process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_webhook_secret_654321';

import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { seedInitialData } from '../config/seed.js';
import { env } from '../config/env.js';
import { verifyCanonicalSignature, getSigningKeys } from '../config/crypto.js';
import { createApp } from '../app.js';
import {
  buildCanonicalEntitlementString,
  SignedLicenseEntitlement,
} from '../services/licenseService.js';
import { AuditLogModel, SubscriptionModel } from '../models/index.js';
import { authenticateWithGoogle } from '../services/authService.js';

let mongodProc: ChildProcess | null = null;
let tmpDbDir: string | null = null;
let server: http.Server;
let baseUrl = '';

async function startEphemeralMongod(): Promise<string> {
  if (process.env.USE_EXTERNAL_MONGODB_URI === 'true' && process.env.MONGODB_URI) {
    return process.env.MONGODB_URI;
  }

  tmpDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-mongod-test-'));
  const port = 27099;

  mongodProc = spawn('mongod', ['--dbpath', tmpDbDir, '--port', String(port), '--bind_ip', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for mongod startup')), 15000);
    mongodProc!.stdout?.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('Waiting for connections')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    mongodProc!.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  return `mongodb://127.0.0.1:${port}/chicken_stall_saas_test`;
}

async function api(
  method: string,
  route: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { status: res.status, body: parsed };
}

before(async () => {
  const uri = await startEphemeralMongod();
  await connectDatabase(uri);
  getSigningKeys();
  await seedInitialData();

  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await disconnectDatabase();
  if (mongodProc) {
    mongodProc.kill('SIGTERM');
    await new Promise<void>((resolve) => mongodProc!.once('exit', () => resolve()));
  }
  if (tmpDbDir && fs.existsSync(tmpDbDir)) {
    fs.rmSync(tmpDbDir, { recursive: true, force: true });
  }
});

test('1. Public plans catalog matches Free/Basic/Advanced/Premium tiers', async () => {
  const res = await api('GET', '/api/v1/plans');
  assert.equal(res.status, 200);
  const slugs = res.body.plans.map((p: any) => p.slug);
  assert.deepEqual(slugs, ['free', 'basic', 'advanced', 'premium']);
});

test('2. User registration, multi-shop ownership, email OTP & refresh token rotation + reuse revocation', async () => {
  const emailA = `owner_a_${Date.now()}@test.com`;
  const regA = await api('POST', '/api/v1/auth/register', {
    name: 'Owner A',
    email: emailA,
    password: 'StrongPassword#2026',
    shopName: 'Main Broiler Stall',
  });
  assert.equal(regA.status, 201);
  assert.ok(regA.body.tokens.accessToken);
  assert.ok(regA.body.tokens.refreshToken);
  assert.equal(regA.body.user.verificationStatus, 'unverified');
  assert.ok(regA.body.initialShop.shop._id);

  const tokenA = regA.body.tokens.accessToken;
  const shopA1Id = regA.body.initialShop.shop._id;
  const refresh1 = regA.body.tokens.refreshToken;

  // Duplicate email rejected
  const dup = await api('POST', '/api/v1/auth/register', {
    name: 'Dup',
    email: emailA,
    password: 'StrongPassword#2026',
  });
  assert.equal(dup.status, 409);

  // Create second shop under same user (Multi-shop support)
  const shop2Res = await api(
    'POST',
    '/api/v1/shops',
    { name: 'Branch Two Stall', address: { city: 'Chennai' } },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(shop2Res.status, 201);
  const shopsList = await api('GET', '/api/v1/shops', undefined, {
    Authorization: `Bearer ${tokenA}`,
  });
  assert.equal(shopsList.body.shops.length, 2);

  // Unverified account cannot initiate paid checkout or manual payment submission
  const plansRes = await api('GET', '/api/v1/plans');
  const advancedPlan = plansRes.body.plans.find((p: any) => p.slug === 'advanced');
  const unverifiedCheckout = await api(
    'POST',
    '/api/v1/payments/manual-submit',
    {
      shopId: shopA1Id,
      planId: advancedPlan._id,
      billingInterval: 'monthly',
      transactionReference: 'UTR123456',
      method: 'upi_manual',
    },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(unverifiedCheckout.status, 403);
  assert.equal(unverifiedCheckout.body.code, 'EMAIL_NOT_VERIFIED');

  // Request OTP & verify email
  const otpReq = await api('POST', '/api/v1/auth/verify-email/request-otp', {}, {
    Authorization: `Bearer ${tokenA}`,
  });
  assert.equal(otpReq.status, 200);
  assert.ok(otpReq.body.devOtp);

  // Cooldown enforced
  const otpRapid = await api('POST', '/api/v1/auth/verify-email/request-otp', {}, {
    Authorization: `Bearer ${tokenA}`,
  });
  assert.equal(otpRapid.status, 429);

  // Invalid OTP rejected
  const badOtp = await api(
    'POST',
    '/api/v1/auth/verify-email/confirm-otp',
    { otp: '000000' },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(badOtp.status, 400);

  // Valid OTP verifies account
  const goodOtp = await api(
    'POST',
    '/api/v1/auth/verify-email/confirm-otp',
    { otp: otpReq.body.devOtp },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(goodOtp.status, 200);
  assert.equal(goodOtp.body.verificationStatus, 'verified');

  // Refresh Token Rotation & Reuse Detection
  const rotated = await api('POST', '/api/v1/auth/refresh', { refreshToken: refresh1 });
  assert.equal(rotated.status, 200);
  const refresh2 = rotated.body.tokens.refreshToken;
  assert.notEqual(refresh1, refresh2);

  // Replaying old refresh1 triggers family revocation -> refresh2 also invalidated!
  const replay = await api('POST', '/api/v1/auth/refresh', { refreshToken: refresh1 });
  assert.equal(replay.status, 401);
  assert.equal(replay.body.code, 'REFRESH_TOKEN_REUSE');

  const afterReuse = await api('POST', '/api/v1/auth/refresh', { refreshToken: refresh2 });
  assert.equal(afterReuse.status, 401);
});

test('3. IDOR protection across users, manual payment approval/rejection, asymmetric RSA license & device limits', async () => {
  // User B tries to access User A's shop
  const regA = await api('POST', '/api/v1/auth/register', {
    name: 'Stall Owner Alpha',
    email: `alpha_${Date.now()}@test.com`,
    password: 'StrongPassword#2026',
    shopName: 'Alpha Poultry',
  });
  const tokenA = regA.body.tokens.accessToken;
  const shopAId = regA.body.initialShop.shop._id;

  const regB = await api('POST', '/api/v1/auth/register', {
    name: 'Stall Owner Beta',
    email: `beta_${Date.now()}@test.com`,
    password: 'StrongPassword#2026',
    shopName: 'Beta Poultry',
  });
  const tokenB = regB.body.tokens.accessToken;

  // IDOR test: Beta attempts to read/modify Alpha's shop, license, devices
  const idorShop = await api('GET', `/api/v1/shops/${shopAId}`, undefined, {
    Authorization: `Bearer ${tokenB}`,
  });
  assert.equal(idorShop.status, 403);

  const idorLic = await api('GET', `/api/v1/licenses/shop/${shopAId}/entitlement`, undefined, {
    Authorization: `Bearer ${tokenB}`,
  });
  assert.equal(idorLic.status, 403);

  // Verify Alpha email
  const otpRes = await api('POST', '/api/v1/auth/verify-email/request-otp', {}, {
    Authorization: `Bearer ${tokenA}`,
  });
  await api(
    'POST',
    '/api/v1/auth/verify-email/confirm-otp',
    { otp: otpRes.body.devOtp },
    { Authorization: `Bearer ${tokenA}` }
  );

  const plans = (await api('GET', '/api/v1/plans')).body.plans;
  const basicPlan = plans.find((p: any) => p.slug === 'basic'); // deviceLimit = 2

  // Alpha submits manual payment -> subscription remains payment_submitted, NOT active paid
  const submitRes = await api(
    'POST',
    '/api/v1/payments/manual-submit',
    {
      shopId: shopAId,
      planId: basicPlan._id,
      billingInterval: 'monthly',
      transactionReference: 'UTR_ALPHA_998877',
      method: 'upi_manual',
      idempotencyKey: `idem_alpha_${Date.now()}`,
    },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(submitRes.status, 201);
  const paymentId = submitRes.body.payment._id;

  // Alpha cannot self-approve payment
  const selfApprove = await api('POST', `/api/v1/admin/payments/${paymentId}/approve`, {}, {
    Authorization: `Bearer ${tokenA}`,
  });
  assert.equal(selfApprove.status, 403);

  // Admin logs in
  const adminLogin = await api('POST', '/api/v1/auth/login', {
    email: env.bootstrapSuperAdminEmail,
    password: env.bootstrapSuperAdminPassword,
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.tokens.accessToken;

  // Admin approves payment -> activates Basic Plan + issues RSA-2048 signed license
  const approveRes = await api('POST', `/api/v1/admin/payments/${paymentId}/approve`, {}, {
    Authorization: `Bearer ${adminToken}`,
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.body.subscription.planSlug, 'basic');
  assert.equal(approveRes.body.subscription.status, 'active');

  // Re-approving same payment is blocked cleanly (idempotency guard)
  const doubleApprove = await api('POST', `/api/v1/admin/payments/${paymentId}/approve`, {}, {
    Authorization: `Bearer ${adminToken}`,
  });
  assert.equal(doubleApprove.status, 409);

  // Fetch public key & shop signed entitlement -> verify completely offline via pure-TS RSA verifier!
  const pubKeyRes = await api('GET', '/api/v1/licenses/public-key');
  const entRes = await api('GET', `/api/v1/licenses/shop/${shopAId}/entitlement`, undefined, {
    Authorization: `Bearer ${tokenA}`,
  });
  assert.equal(entRes.status, 200);
  const ent: SignedLicenseEntitlement = entRes.body.entitlement;
  const canonical = buildCanonicalEntitlementString({
    id: ent.id,
    licenseKey: ent.licenseKey,
    customerId: ent.customerId,
    customerEmail: ent.customerEmail,
    shopId: ent.shopId,
    businessName: ent.businessName,
    subscriptionId: ent.subscriptionId,
    planId: ent.planId,
    planSlug: ent.planSlug,
    planName: ent.planName,
    status: ent.status,
    features: ent.features,
    maxDevices: ent.maxDevices,
    issuedAt: ent.issuedAt,
    expiresAt: ent.expiresAt,
    gracePeriodExpiresAt: ent.gracePeriodExpiresAt,
    offlineRefreshDeadline: ent.offlineRefreshDeadline,
    alg: ent.alg,
    keyId: ent.keyId,
  });

  // Asymmetric RS256 verification succeeds for genuine token & rejects tampering
  assert.equal(verifyCanonicalSignature(canonical, ent.signature, pubKeyRes.body.publicKeyPem), true);
  const tamperedCanonical = buildCanonicalEntitlementString({ ...ent, features: ['all'] });
  assert.equal(verifyCanonicalSignature(tamperedCanonical, ent.signature, pubKeyRes.body.publicKeyPem), false);

  // Device activation enforces Basic Plan limit (2 devices max)
  const d1 = await api(
    'POST',
    '/api/v1/devices/activate',
    { shopId: shopAId, deviceIdentifier: 'android-pos-1', deviceName: 'Counter 1', platform: 'android' },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(d1.status, 200);
  assert.ok(d1.body.deviceCredential);

  const d2 = await api(
    'POST',
    '/api/v1/devices/activate',
    { shopId: shopAId, deviceIdentifier: 'android-pos-2', deviceName: 'Counter 2', platform: 'android' },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(d2.status, 200);

  const d3 = await api(
    'POST',
    '/api/v1/devices/activate',
    { shopId: shopAId, deviceIdentifier: 'android-pos-3', deviceName: 'Counter 3', platform: 'android' },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(d3.status, 403);
  assert.equal(d3.body.code, 'DEVICE_LIMIT_REACHED');

  // Online license + device credential verification
  const onlineVerify = await api('POST', '/api/v1/licenses/verify', {
    entitlement: ent,
    deviceIdentifier: 'android-pos-1',
    deviceCredential: d1.body.deviceCredential,
  });
  assert.equal(onlineVerify.status, 200);
  assert.equal(onlineVerify.body.valid, true);
  assert.equal(onlineVerify.body.deviceValid, true);

  // Spoofed deviceIdentifier without valid credential fails device verification
  const spoofVerify = await api('POST', '/api/v1/licenses/verify', {
    entitlement: ent,
    deviceIdentifier: 'android-pos-1',
    deviceCredential: 'forged_cred',
  });
  assert.equal(spoofVerify.body.deviceValid, false);
  assert.equal(spoofVerify.body.valid, false);

  // Deactivate device 1 frees slot for device 3
  const deact = await api(
    'POST',
    `/api/v1/devices/${d1.body.device.id}/deactivate`,
    { reason: 'Phone replaced' },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(deact.status, 200);

  const d3Retry = await api(
    'POST',
    '/api/v1/devices/activate',
    { shopId: shopAId, deviceIdentifier: 'android-pos-3', deviceName: 'Counter 3', platform: 'android' },
    { Authorization: `Bearer ${tokenA}` }
  );
  assert.equal(d3Retry.status, 200);

  // Admin revokes license -> fetched entitlement carries status 'revoked' and local offline policy strips paid features
  const revRes = await api(
    'POST',
    `/api/v1/admin/licenses/${ent.id}/revoke`,
    { reason: 'Chargeback dispute investigation' },
    { Authorization: `Bearer ${adminToken}` }
  );
  assert.equal(revRes.status, 200);

  const revokedEntRes = await api('GET', `/api/v1/licenses/shop/${shopAId}/entitlement`, undefined, {
    Authorization: `Bearer ${tokenA}`,
  });
  assert.equal(revokedEntRes.status, 200);
  assert.equal(revokedEntRes.body.entitlement.status, 'revoked');
});

test('4. Razorpay checkout signature verification, webhook raw HMAC & idempotency, RBAC separation', async () => {
  const reg = await api('POST', '/api/v1/auth/register', {
    name: 'Gateway Stall Owner',
    email: `gw_${Date.now()}@test.com`,
    password: 'StrongPassword#2026',
    shopName: 'Gateway Poultry',
  });
  const token = reg.body.tokens.accessToken;
  const shopId = reg.body.initialShop.shop._id;

  const otpRes = await api('POST', '/api/v1/auth/verify-email/request-otp', {}, {
    Authorization: `Bearer ${token}`,
  });
  await api(
    'POST',
    '/api/v1/auth/verify-email/confirm-otp',
    { otp: otpRes.body.devOtp },
    { Authorization: `Bearer ${token}` }
  );

  const plans = (await api('GET', '/api/v1/plans')).body.plans;
  const advPlan = plans.find((p: any) => p.slug === 'advanced');

  const orderRes = await api(
    'POST',
    '/api/v1/payments/checkout/order',
    {
      shopId,
      planId: advPlan._id,
      billingInterval: 'monthly',
      idempotencyKey: 'checkout_idem_1',
    },
    { Authorization: `Bearer ${token}` }
  );
  assert.equal(orderRes.status, 200);
  const orderId = orderRes.body.orderId;

  // Idempotent replay returns exact same order
  const orderReplay = await api(
    'POST',
    '/api/v1/payments/checkout/order',
    {
      shopId,
      planId: advPlan._id,
      billingInterval: 'monthly',
      idempotencyKey: 'checkout_idem_1',
    },
    { Authorization: `Bearer ${token}` }
  );
  assert.equal(orderReplay.body.orderId, orderId);
  assert.equal(orderReplay.body.idempotentReplay, true);

  // Forged signature rejected
  const forgedVerify = await api(
    'POST',
    '/api/v1/payments/checkout/verify',
    {
      shopId,
      orderId,
      razorpayPaymentId: 'pay_forged_1',
      razorpaySignature: 'server_verified_sig',
    },
    { Authorization: `Bearer ${token}` }
  );
  assert.equal(forgedVerify.status, 400);

  // Valid Razorpay webhook activates subscription idempotently
  const webhookPayload = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_webhook_real_001',
          order_id: orderId,
          status: 'captured',
        },
      },
    },
  });
  const webhookSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
    .update(webhookPayload)
    .digest('hex');

  const wh1 = await fetch(`${baseUrl}/api/v1/payments/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': webhookSig,
      'X-Razorpay-Event-Id': 'evt_unique_100',
    },
    body: webhookPayload,
  });
  assert.equal(wh1.status, 200);
  const wh1Body: any = await wh1.json();
  assert.equal(wh1Body.handled, true);
  assert.equal(wh1Body.duplicate, false);

  // Duplicate webhook is ignored safely
  const wh2 = await fetch(`${baseUrl}/api/v1/payments/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': webhookSig,
      'X-Razorpay-Event-Id': 'evt_unique_100',
    },
    body: webhookPayload,
  });
  const wh2Body: any = await wh2.json();
  assert.equal(wh2Body.duplicate, true);

  const subCheck = await SubscriptionModel.findOne({ shopId });
  assert.equal(subCheck?.planSlug, 'advanced');
  assert.equal(subCheck?.status, 'active');

  // Super Admin exclusive RBAC check: regular customer cannot hit /api/v1/super-admin/admins
  const forbiddenSuper = await api('GET', '/api/v1/super-admin/admins', undefined, {
    Authorization: `Bearer ${token}`,
  });
  assert.equal(forbiddenSuper.status, 403);
});

test('5. Transient email backup validates recipients, handles unconfigured transport cleanly, and stores zero shop business data in MongoDB', async () => {
  const reg = await api('POST', '/api/v1/auth/register', {
    name: 'Backup Owner',
    email: `backup_${Date.now()}@test.com`,
    password: 'StrongPassword#2026',
    shopName: 'Backup Chicken Shop',
  });
  assert.equal(reg.status, 201);
  const token = reg.body.tokens.accessToken;

  // Unauthenticated request rejected
  const unauth = await api('POST', '/api/v1/users/email-backup', {
    payload: { sales: [], expenses: [], stock: [] },
  });
  assert.equal(unauth.status, 401);

  // Unverified user cannot relay backup to a different third-party email
  const differentEmail = await api(
    'POST',
    '/api/v1/users/email-backup',
    {
      recipientEmail: 'someoneelse@example.com',
      payload: { sales: [{ id: 's1', totalAmount: 250 }], expenses: [], stock: [] },
    },
    { Authorization: `Bearer ${token}` }
  );
  assert.equal(differentEmail.status, 403);
  assert.equal(differentEmail.body.code, 'EMAIL_NOT_VERIFIED');

  // Sending to own account email proceeds cleanly; in test mode without SMTP/relay returns 503 cleanly
  const ownEmailRes = await api(
    'POST',
    '/api/v1/users/email-backup',
    {
      payload: {
        sales: [{ id: 's1', weight: 1.5, totalAmount: 300 }],
        expenses: [{ id: 'e1', amount: 100 }],
        stock: [{ id: 'st1', openingStock: 50 }],
        settings: { shopName: 'Backup Chicken Shop' },
      },
    },
    { Authorization: `Bearer ${token}` }
  );
  assert.ok([200, 503].includes(ownEmailRes.status));
  if (ownEmailRes.status === 503) {
    assert.equal(ownEmailRes.body.emailSent, false);
  }

  // Verify audit log only captures metadata counts and NEVER stores raw sales/expenses/stock records
  const auditEntry = await AuditLogModel.findOne({ action: 'LOCAL_BACKUP_EMAILED' }).sort({ createdAt: -1 });
  assert.ok(auditEntry);
  assert.equal(auditEntry.details?.salesCount, 1);
  assert.equal((auditEntry.details as any)?.sales, undefined);
});

test('6. Admin suspension immediately blocks customer JWT/refresh/license and device deactivation is reported in entitlement sync', async () => {
  const email = `blocked_${Date.now()}@test.com`;
  const reg = await api('POST', '/api/v1/auth/register', {
    name: 'Blocked Test Owner',
    email,
    password: 'StrongPassword#2026',
    shopName: 'Blocked Poultry',
  });
  assert.equal(reg.status, 201);
  const custToken = reg.body.tokens.accessToken;
  const custRefresh = reg.body.tokens.refreshToken;
  const shopId = reg.body.initialShop.shop._id;
  const userId = reg.body.user.id;

  // Activate a device and verify entitlement reports it active
  const devId = `dev_sync_${Date.now()}`;
  const actDev = await api(
    'POST',
    '/api/v1/devices/activate',
    { shopId, deviceIdentifier: devId, deviceName: 'Counter Phone', platform: 'android' },
    { Authorization: `Bearer ${custToken}` }
  );
  assert.equal(actDev.status, 200);
  const deviceRecordId = actDev.body.device.id || actDev.body.device._id;

  const entActive = await api(
    'GET',
    `/api/v1/licenses/shop/${shopId}/entitlement?deviceIdentifier=${encodeURIComponent(devId)}`,
    undefined,
    { Authorization: `Bearer ${custToken}` }
  );
  assert.equal(entActive.status, 200);
  assert.equal(entActive.body.deviceDeactivated, false);

  // Admin logs in and deactivates the device
  const adminLogin = await api('POST', '/api/v1/auth/login', {
    email: env.bootstrapSuperAdminEmail,
    password: env.bootstrapSuperAdminPassword,
  });
  const adminToken = adminLogin.body.tokens.accessToken;

  const deactRes = await api(
    'POST',
    `/api/v1/admin/devices/${deviceRecordId}/deactivate`,
    { reason: 'Lost counter phone' },
    { Authorization: `Bearer ${adminToken}` }
  );
  assert.equal(deactRes.status, 200);

  const entDeact = await api(
    'GET',
    `/api/v1/licenses/shop/${shopId}/entitlement?deviceIdentifier=${encodeURIComponent(devId)}`,
    undefined,
    { Authorization: `Bearer ${custToken}` }
  );
  assert.equal(entDeact.status, 200);
  assert.equal(entDeact.body.deviceDeactivated, true);

  // Admin suspends user -> /auth/me immediately returns 403 ACCOUNT_SUSPENDED and refresh fails
  const suspendRes = await api(
    'PATCH',
    `/api/v1/admin/customers/${userId}/status`,
    { accountStatus: 'suspended' },
    { Authorization: `Bearer ${adminToken}` }
  );
  assert.equal(suspendRes.status, 200);

  const meBlocked = await api('GET', '/api/v1/auth/me', undefined, {
    Authorization: `Bearer ${custToken}`,
  });
  assert.equal(meBlocked.status, 403);
  assert.equal(meBlocked.body.code, 'ACCOUNT_SUSPENDED');

  const refreshBlocked = await api('POST', '/api/v1/auth/refresh', {
    refreshToken: custRefresh,
  });
  assert.ok([401, 403].includes(refreshBlocked.status));
});

test('7. Google Auth verifies audience, blocks admin/unverified/suspended, and provisions verified customer + shop', async () => {
  process.env.GOOGLE_WEB_CLIENT_ID = 'test-web-client.apps.googleusercontent.com';

  // Wrong audience rejected
  await assert.rejects(
    () =>
      authenticateWithGoogle({ idToken: 'fake_id_token_123456789012' }, async () => ({
        sub: 'sub_bad_aud',
        email: 'bad@test.com',
        emailVerified: true,
        name: 'Bad Aud',
        audience: 'wrong-client.apps.googleusercontent.com',
      })),
    (err: any) => err.code === 'INVALID_GOOGLE_AUDIENCE'
  );

  // Admin email rejected from Google customer login
  await assert.rejects(
    () =>
      authenticateWithGoogle({ idToken: 'fake_id_token_123456789012' }, async () => ({
        sub: 'sub_admin',
        email: env.bootstrapSuperAdminEmail,
        emailVerified: true,
        name: 'Super Admin',
        audience: 'test-web-client.apps.googleusercontent.com',
      })),
    (err: any) => err.code === 'ADMIN_USE_EMAIL_OTP'
  );

  // Valid customer Google login provisions verified customer + initial shop + JWT
  const gEmail = `google_owner_${Date.now()}@gmail.com`;
  const authRes = await authenticateWithGoogle(
    { idToken: 'fake_id_token_123456789012', shopName: 'Google Poultry Hub' },
    async () => ({
      sub: `google_sub_${Date.now()}`,
      email: gEmail,
      emailVerified: true,
      name: 'Google Owner',
      audience: 'test-web-client.apps.googleusercontent.com',
    })
  );
  assert.equal(authRes.user.email, gEmail);
  assert.equal(authRes.user.verificationStatus, 'verified');
  assert.ok(authRes.initialShop?.shop?._id);
  assert.ok(authRes.tokens.accessToken);
  assert.ok(authRes.tokens.refreshToken);

  // Public /api/v1/auth/providers reports configured Google Web Client ID
  const providers = await api('GET', '/api/v1/auth/providers');
  assert.equal(providers.status, 200);
  assert.equal(providers.body.googleEnabled, true);
  assert.equal(providers.body.googleWebClientId, 'test-web-client.apps.googleusercontent.com');
});
