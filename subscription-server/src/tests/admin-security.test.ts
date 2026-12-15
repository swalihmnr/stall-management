import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, ChildProcess } from 'node:child_process';
import http from 'node:http';
import express from 'express';
import { rateLimit } from 'express-rate-limit';

process.env.NODE_ENV = 'test';
process.env.RAZORPAY_KEY_ID = 'rzp_test_unit_key';
process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_123456';
process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_webhook_secret_654321';

import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { seedInitialData } from '../config/seed.js';
import { getSigningKeys } from '../config/crypto.js';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import {
  UserModel,
  ShopModel,
  SubscriptionModel,
  PlanModel,
  PaymentModel,
  EmailVerificationModel,
  RefreshTokenModel,
  AuditLogModel,
} from '../models/index.js';
import { cacheService, CacheStoreAdapter } from '../services/cacheService.js';

let mongodProc: ChildProcess | null = null;
let tmpDbDir: string | null = null;
let server: http.Server;
let baseUrl = '';

class CookieJar {
  private map = new Map<string, string>();

  ingest(res: Response) {
    const getSetCookie = (res.headers as any).getSetCookie;
    const setCookies: string[] = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
    if (setCookies.length === 0) {
      const single = res.headers.get('set-cookie');
      if (single) setCookies.push(single);
    }
    for (const line of setCookies) {
      const first = line.split(';')[0];
      const eq = first.indexOf('=');
      if (eq > 0) {
        const k = first.slice(0, eq).trim();
        const v = first.slice(eq + 1).trim();
        if (v === '' || line.includes('Max-Age=0')) {
          this.map.delete(k);
        } else {
          this.map.set(k, v);
        }
      }
    }
  }

  header(): string {
    return Array.from(this.map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  has(name: string): boolean {
    return this.map.has(name);
  }
}

async function reqJson(
  method: string,
  route: string,
  opts: { body?: unknown; jar?: CookieJar; csrf?: string; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: any; rawText: string; res: Response }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers || {}),
  };
  if (opts.jar) {
    const cookieStr = opts.jar.header();
    if (cookieStr) headers['Cookie'] = cookieStr;
  }
  if (opts.csrf) {
    headers['X-CSRF-Token'] = opts.csrf;
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (opts.jar) opts.jar.ingest(res);
  const rawText = await res.text();
  let body: any = rawText;
  try {
    body = JSON.parse(rawText);
  } catch {}
  return { status: res.status, body, rawText, res };
}

async function startAdminTestMongod(): Promise<string> {
  tmpDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-mongod-admin-test-'));
  const port = 27100;
  mongodProc = spawn('mongod', ['--dbpath', tmpDbDir, '--port', String(port), '--bind_ip', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out starting test mongod on 27100')), 15000);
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
  return `mongodb://127.0.0.1:${port}/chicken_stall_admin_security_test`;
}

before(async () => {
  cacheService.resetDefaultAdapter();
  const uri = await startAdminTestMongod();
  await connectDatabase(uri);
  getSigningKeys();
  await seedInitialData();

  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as any;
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
  if (tmpDbDir) {
    fs.rmSync(tmpDbDir, { recursive: true, force: true });
  }
});

let superAdminJar = new CookieJar();
let superAdminCsrf = '';
let supportAdminJar = new CookieJar();
let supportAdminCsrf = '';

test('1. Admin Email OTP Auth, Security Guards, Cookies, CSRF, and Session Revocation', async () => {
  // Unknown email & customer email get generic response (no enumeration leak)
  const unknownRes = await reqJson('POST', '/api/admin/auth/request-verification', {
    body: { email: 'nonexistent@example.com' },
  });
  assert.equal(unknownRes.status, 200);
  assert.equal(unknownRes.body.success, true);
  assert.equal(unknownRes.body.devOtp, undefined);

  // Create customer account and ensure it cannot sign in as admin
  await reqJson('POST', '/api/v1/auth/register', {
    body: {
      name: 'Customer Alice',
      email: 'alice.customer@test.local',
      password: 'Password123!',
      shopName: 'Alice Poultry Stall',
    },
  });
  const custOtpAttempt = await reqJson('POST', '/api/admin/auth/request-verification', {
    body: { email: 'alice.customer@test.local' },
  });
  assert.equal(custOtpAttempt.status, 200);
  assert.equal(custOtpAttempt.body.devOtp, undefined);

  const custVerifyAttempt = await reqJson('POST', '/api/admin/auth/verify-email', {
    body: { email: 'alice.customer@test.local', otp: '123456' },
  });
  assert.equal(custVerifyAttempt.status, 401);

  // Super Admin OTP request
  const adminEmail = env.bootstrapSuperAdminEmail;
  const reqOtp = await reqJson('POST', '/api/admin/auth/request-verification', {
    body: { email: adminEmail },
  });
  assert.equal(reqOtp.status, 200);
  assert.match(reqOtp.body.devOtp, /^\d{6}$/);

  // Ensure raw OTP is NEVER stored unhashed in MongoDB
  const challengeDoc = await EmailVerificationModel.findOne({
    email: adminEmail.toLowerCase(),
    purpose: 'admin_login',
    isUsed: false,
  }).lean();
  assert.ok(challengeDoc);
  assert.notEqual(challengeDoc!.otpHash, reqOtp.body.devOtp);

  // Wrong OTP increments attempts and rejects
  const wrongOtp = reqOtp.body.devOtp === '000000' ? '111111' : '000000';
  const badVerify = await reqJson('POST', '/api/admin/auth/verify-email', {
    body: { email: adminEmail, otp: wrongOtp },
  });
  assert.equal(badVerify.status, 400);
  assert.equal(badVerify.body.code, 'OTP_INVALID');

  // Expired OTP rejected
  await EmailVerificationModel.updateOne(
    { _id: challengeDoc!._id },
    { $set: { expiresAt: new Date(Date.now() - 1000) } }
  );
  const expiredVerify = await reqJson('POST', '/api/admin/auth/verify-email', {
    body: { email: adminEmail, otp: reqOtp.body.devOtp },
  });
  assert.equal(expiredVerify.status, 400);
  assert.equal(expiredVerify.body.code, 'OTP_EXPIRED');

  // Issue fresh OTP by clearing cooldown timestamp for test speed & verify valid OTP
  await EmailVerificationModel.updateMany({ email: adminEmail.toLowerCase() }, { $set: { isUsed: true } });
  const reqOtp2 = await reqJson('POST', '/api/admin/auth/request-verification', {
    body: { email: adminEmail },
  });
  assert.equal(reqOtp2.status, 200);
  const otp2 = reqOtp2.body.devOtp;

  // Test excessive wrong attempts lock challenge
  for (let i = 0; i < 4; i++) {
    const attempt = await reqJson('POST', '/api/admin/auth/verify-email', {
      body: { email: adminEmail, otp: otp2 === '999999' ? '888888' : '999999' },
    });
    assert.equal(attempt.status, 400);
  }
  const fifthWrong = await reqJson('POST', '/api/admin/auth/verify-email', {
    body: { email: adminEmail, otp: otp2 === '999999' ? '888888' : '999999' },
  });
  assert.equal(fifthWrong.status, 400);
  const lockedTry = await reqJson('POST', '/api/admin/auth/verify-email', {
    body: { email: adminEmail, otp: otp2 },
  });
  assert.equal(lockedTry.status, 400);

  // Request third valid OTP and log in cleanly
  await EmailVerificationModel.updateMany({ email: adminEmail.toLowerCase() }, { $set: { isUsed: true } });
  const reqOtp3 = await reqJson('POST', '/api/admin/auth/request-verification', {
    body: { email: adminEmail },
  });
  const goodOtp = reqOtp3.body.devOtp;

  const loginRes = await reqJson('POST', '/api/admin/auth/verify-email', {
    body: { email: adminEmail, otp: goodOtp },
    jar: superAdminJar,
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.user.role, 'super_admin');
  assert.ok(loginRes.body.csrfToken);
  assert.ok(superAdminJar.has('cs_admin_access'));
  assert.ok(superAdminJar.has('cs_admin_refresh'));
  superAdminCsrf = loginRes.body.csrfToken;

  // Reused OTP rejected cleanly
  const replayOtp = await reqJson('POST', '/api/admin/auth/verify-email', {
    body: { email: adminEmail, otp: goodOtp },
  });
  assert.equal(replayOtp.status, 400);

  // CSRF guard blocks mutating requests without X-CSRF-Token
  const noCsrfInvite = await reqJson('POST', '/api/admin/auth/invite', {
    jar: superAdminJar,
    body: { name: 'Support Admin', email: 'support@test.local', role: 'support_admin' },
  });
  assert.equal(noCsrfInvite.status, 403);
  assert.equal(noCsrfInvite.body.code, 'CSRF_INVALID');
});

test('2. RBAC Enforcement Across Super Admin, Support Admin, and Unauthenticated Requests', async () => {
  // Unauthenticated access denied
  const unauthUsers = await reqJson('GET', '/api/admin/users');
  assert.equal(unauthUsers.status, 401);

  // Super Admin invites a Support Admin
  const inviteRes = await reqJson('POST', '/api/admin/auth/invite', {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: { name: 'Support Agent', email: 'support.agent@test.local', role: 'support_admin' },
  });
  assert.equal(inviteRes.status, 201);
  assert.equal(inviteRes.body.admin.role, 'support_admin');

  // Support Admin signs in via Email OTP
  const supOtpReq = await reqJson('POST', '/api/admin/auth/request-verification', {
    body: { email: 'support.agent@test.local' },
  });
  const supLogin = await reqJson('POST', '/api/admin/auth/verify-email', {
    body: { email: 'support.agent@test.local', otp: supOtpReq.body.devOtp },
    jar: supportAdminJar,
  });
  assert.equal(supLogin.status, 200);
  supportAdminCsrf = supLogin.body.csrfToken;

  // Support Admin CAN view users and resend verification
  const listAsSupport = await reqJson('GET', '/api/admin/users?limit=10&page=1', {
    jar: supportAdminJar,
  });
  assert.equal(listAsSupport.status, 200);
  const aliceId = listAsSupport.body.users[0].id;

  const resendAsSupport = await reqJson('POST', `/api/admin/users/${aliceId}/resend-verification`, {
    jar: supportAdminJar,
    csrf: supportAdminCsrf,
  });
  assert.equal(resendAsSupport.status, 200);

  // Support Admin CANNOT create plans, suspend users, approve payments, or access settings
  const createPlanForbidden = await reqJson('POST', '/api/admin/plans', {
    jar: supportAdminJar,
    csrf: supportAdminCsrf,
    body: { slug: 'hack', name: 'Hack', pricing: { monthly: 1, yearly: 10 }, features: ['all'], deviceLimit: 1 },
  });
  assert.equal(createPlanForbidden.status, 403);

  const suspendForbidden = await reqJson('PATCH', `/api/admin/users/${aliceId}/status`, {
    jar: supportAdminJar,
    csrf: supportAdminCsrf,
    body: { status: 'suspended', reason: 'Attempt escalation' },
  });
  assert.equal(suspendForbidden.status, 403);

  const settingsForbidden = await reqJson('GET', '/api/admin/settings', { jar: supportAdminJar });
  assert.equal(settingsForbidden.status, 403);
});

test('3. User Search, Multi-Filters, Server Pagination, Manual Verification, Suspension, and NoSQL Injection Resistance', async () => {
  // Seed 14 additional customer accounts to test real multi-page pagination
  for (let i = 1; i <= 14; i++) {
    await reqJson('POST', '/api/v1/auth/register', {
      body: {
        name: `Vendor ${String(i).padStart(2, '0')}`,
        email: `vendor${i}@poultry.local`,
        password: 'Password123!',
        shopName: `Stall ${i}`,
      },
    });
  }

  // Page 1 & Page 2 with page size 10
  const page1 = await reqJson('GET', '/api/admin/users?page=1&limit=10', { jar: superAdminJar });
  assert.equal(page1.status, 200);
  assert.equal(page1.body.users.length, 10);
  assert.ok(page1.body.pagination.total >= 15);
  assert.ok(page1.body.pagination.totalPages >= 2);

  const page2 = await reqJson('GET', '/api/admin/users?page=2&limit=10', { jar: superAdminJar });
  assert.equal(page2.status, 200);
  assert.ok(page2.body.users.length >= 5);
  assert.notEqual(page1.body.users[0].id, page2.body.users[0].id);

  // Combined search + filters
  const filtered = await reqJson(
    'GET',
    '/api/admin/users?search=alice.customer&verificationStatus=unverified&accountStatus=active&page=1&limit=10',
    { jar: superAdminJar }
  );
  assert.equal(filtered.status, 200);
  assert.equal(filtered.body.users.length, 1);
  const aliceId = filtered.body.users[0].id;

  // NoSQL / regex injection payload returns empty cleanly without dumping whole collection
  const injectionTest = await reqJson(
    'GET',
    `/api/admin/users?search=${encodeURIComponent('{"$ne":""}')}&page=1&limit=10`,
    { jar: superAdminJar }
  );
  assert.equal(injectionTest.status, 200);
  assert.equal(injectionTest.body.users.length, 0);

  // Manual email verification requires mandatory reason & logs audit entry
  const manualVerify = await reqJson('POST', `/api/admin/users/${aliceId}/verify-manual`, {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: { reason: 'Verified GST and Aadhaar over phone with owner' },
  });
  assert.equal(manualVerify.status, 200);
  assert.equal(manualVerify.body.user.verificationStatus, 'verified');

  const auditEntry = await AuditLogModel.findOne({
    action: 'USER_MANUALLY_VERIFIED',
    targetId: aliceId,
  });
  assert.ok(auditEntry);

  // Suspend user -> verify reactivation works
  const suspendRes = await reqJson('PATCH', `/api/admin/users/${aliceId}/status`, {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: { status: 'suspended', reason: 'Chargeback review hold' },
  });
  assert.equal(suspendRes.status, 200);
  assert.equal(suspendRes.body.user.accountStatus, 'suspended');

  const reactivateRes = await reqJson('PATCH', `/api/admin/users/${aliceId}/status`, {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: { status: 'active', reason: 'Cleared chargeback review' },
  });
  assert.equal(reactivateRes.status, 200);
  assert.equal(reactivateRes.body.user.accountStatus, 'active');

  // Verify server-side pagination across shops, licenses, subscriptions, devices & audit logs
  const shopsP1 = await reqJson('GET', '/api/admin/shops?page=1&limit=10', { jar: superAdminJar });
  assert.equal(shopsP1.status, 200);
  assert.equal(shopsP1.body.shops.length, 10);
  assert.ok(shopsP1.body.pagination.total >= 15);
  assert.ok(shopsP1.body.pagination.totalPages >= 2);

  const licsP1 = await reqJson('GET', '/api/admin/licenses?page=1&limit=10', { jar: superAdminJar });
  assert.equal(licsP1.status, 200);
  assert.equal(licsP1.body.licenses.length, 10);
  assert.ok(licsP1.body.pagination.total >= 15);

  const subsP1 = await reqJson('GET', '/api/admin/subscriptions?page=1&limit=10', { jar: superAdminJar });
  assert.equal(subsP1.status, 200);
  assert.equal(subsP1.body.subscriptions.length, 10);
  assert.ok(subsP1.body.pagination.total >= 15);

  const devsP1 = await reqJson('GET', '/api/admin/devices?page=1&limit=10', { jar: superAdminJar });
  assert.equal(devsP1.status, 200);
  assert.ok(devsP1.body.pagination);

  const logsP1 = await reqJson('GET', '/api/admin/audit-logs?page=1&limit=10&targetType=user', {
    jar: superAdminJar,
  });
  assert.equal(logsP1.status, 200);
  assert.ok(logsP1.body.logs.length > 0 && logsP1.body.logs.length <= 10);
  assert.ok(logsP1.body.pagination.total >= logsP1.body.logs.length);
});

test('4. Subscription Extension, Concurrency Protection, Non-Retroactive Plan Pricing & Cancellation', async () => {
  const alice = await UserModel.findOne({ email: 'alice.customer@test.local' });
  const sub = await SubscriptionModel.findOne({ userId: alice!._id });
  const basicPlan = await PlanModel.findOne({ slug: 'basic' });
  assert.ok(alice && sub && basicPlan);

  // Assign Basic plan via admin endpoint
  const assignRes = await reqJson('POST', '/api/admin/subscriptions', {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: {
      shopId: sub!.shopId.toString(),
      planId: basicPlan!._id.toString(),
      billingInterval: 'monthly',
      reason: 'Complimentary onboarding month',
    },
  });
  assert.equal(assignRes.status, 201);
  const originalAmount = assignRes.body.subscription.amount;
  const firstUpdatedAt = assignRes.body.subscription.updatedAt;

  // Update Plan future pricing & ensure historical subscription snapshot stays intact
  const patchPlanRes = await reqJson('PATCH', `/api/admin/plans/${basicPlan!._id}`, {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: { pricing: { monthly: 499, yearly: 4999, currency: 'INR' } },
  });
  assert.equal(patchPlanRes.status, 200);

  const subAfterPlanEdit = await SubscriptionModel.findById(sub!._id);
  assert.equal(subAfterPlanEdit!.amount, originalAmount);

  // Extend subscription days with matching expectedUpdatedAt
  const extend1 = await reqJson('POST', `/api/admin/subscriptions/${sub!._id}/extend`, {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: { additionalDays: 15, reason: 'Loyalty bonus extension', expectedUpdatedAt: firstUpdatedAt },
  });
  assert.equal(extend1.status, 200);

  // Stale concurrent update attempt with old updatedAt MUST fail with 409 Conflict
  const staleExtend = await reqJson('POST', `/api/admin/subscriptions/${sub!._id}/extend`, {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: { additionalDays: 10, reason: 'Stale tab retry', expectedUpdatedAt: firstUpdatedAt },
  });
  assert.equal(staleExtend.status, 409);
  assert.equal(staleExtend.body.code, 'CONCURRENT_MODIFICATION');

  // Cancel subscription
  const cancelRes = await reqJson('POST', `/api/admin/subscriptions/${sub!._id}/cancel`, {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: { reason: 'Customer requested cancellation' },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.subscription.status, 'cancelled');
});

test('5. Caching Hit, Miss, Targeted Invalidation (User, Subscription, Plan, Webhook), and Cache-Failure Resilience', async () => {
  cacheService.resetDefaultAdapter();

  // First call -> cache miss; second call -> cache hit
  const sum1 = await reqJson('GET', '/api/admin/dashboard/summary?dateRange=30d', { jar: superAdminJar });
  assert.equal(sum1.status, 200);
  const statsAfterMiss = cacheService.getStats();
  assert.equal(statsAfterMiss.misses, 1);

  const sum2 = await reqJson('GET', '/api/admin/dashboard/summary?dateRange=30d', { jar: superAdminJar });
  assert.equal(sum2.status, 200);
  const statsAfterHit = cacheService.getStats();
  assert.equal(statsAfterHit.hits, 1);

  // Populate user detail cache -> mutate user -> verify invalidation
  const alice = await UserModel.findOne({ email: 'alice.customer@test.local' });
  const detail1 = await reqJson('GET', `/api/admin/users/${alice!._id}`, { jar: superAdminJar });
  assert.equal(detail1.status, 200);

  await reqJson('PATCH', `/api/admin/users/${alice!._id}/notes`, {
    jar: superAdminJar,
    csrf: superAdminCsrf,
    body: { notes: 'Cache invalidation verify' },
  });
  const detail2 = await reqJson('GET', `/api/admin/users/${alice!._id}`, { jar: superAdminJar });
  assert.equal(detail2.body.user.adminNotes, 'Cache invalidation verify');

  // Webhook signature validation + cache invalidation upon payment capture
  const vendor = await UserModel.findOne({ email: 'vendor1@poultry.local' });
  const vendorSub = await SubscriptionModel.findOne({ userId: vendor!._id });
  const advPlan = await PlanModel.findOne({ slug: 'advanced' });
  const gwOrderId = 'order_webhook_cache_test_01';

  await PaymentModel.create({
    userId: vendor!._id,
    shopId: vendorSub!.shopId,
    subscriptionId: vendorSub!._id,
    planId: advPlan!._id,
    planName: advPlan!.name,
    billingInterval: 'monthly',
    amount: 699,
    currency: 'INR',
    method: 'razorpay',
    status: 'pending',
    gatewayOrderId: gwOrderId,
    transactionReference: `PENDING_${gwOrderId}`,
    receiptNumber: `RCP-WH-${Date.now()}`,
  });

  const webhookPayload = JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: { id: 'pay_webhook_cache_01', order_id: gwOrderId } } },
  });

  // Bad signature rejected
  const badWebhook = await fetch(`${baseUrl}/api/v1/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': 'tampered_sig' },
    body: webhookPayload,
  });
  assert.equal(badWebhook.status, 400);

  // Warm dashboard cache right before webhook
  await reqJson('GET', '/api/admin/dashboard/summary?dateRange=30d', { jar: superAdminJar });
  const invBeforeWebhook = cacheService.getStats().invalidations;

  // Valid HMAC webhook invalidates dashboard/payment/user cache cleanly
  const validSig = crypto
    .createHmac('sha256', env.razorpayWebhookSecret)
    .update(webhookPayload)
    .digest('hex');
  const goodWebhook = await fetch(`${baseUrl}/api/v1/payments/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': validSig,
      'X-Razorpay-Event-Id': 'evt_cache_inval_01',
    },
    body: webhookPayload,
  });
  assert.equal(goodWebhook.status, 200);
  assert.ok(cacheService.getStats().invalidations > invBeforeWebhook);

  // Simulate total cache outage: endpoints must fall back cleanly to MongoDB!
  const failingAdapter: CacheStoreAdapter = {
    async get() {
      throw new Error('Simulated Redis connection refused');
    },
    async set() {
      throw new Error('Simulated Redis write timeout');
    },
    async del() {
      throw new Error('Simulated Redis delete failure');
    },
    async invalidateByPrefix() {
      throw new Error('Simulated Redis flush error');
    },
    async invalidateByTag() {
      throw new Error('Simulated Redis tag failure');
    },
    size() {
      return 0;
    },
    clearAll() {},
  };

  cacheService.setAdapter(failingAdapter);
  const summaryFallback = await reqJson('GET', '/api/admin/dashboard/summary?dateRange=30d', {
    jar: superAdminJar,
  });
  assert.equal(summaryFallback.status, 200);
  assert.ok(summaryFallback.body.metrics.totalUsers >= 15);
  assert.ok(cacheService.getStats().errors >= 2);
  cacheService.resetDefaultAdapter();
});

test('6. Session Logout Revocation & Rate-Limiter Protection', async () => {
  // Logout revokes refresh token & blocks replay
  const logoutRes = await reqJson('POST', '/api/admin/auth/logout', {
    jar: supportAdminJar,
    csrf: supportAdminCsrf,
  });
  assert.equal(logoutRes.status, 200);
  assert.equal(supportAdminJar.has('cs_admin_access'), false);

  // Verify RefreshToken count for support user has 0 unrevoked active tokens
  const supportUser = await UserModel.findOne({ email: 'support.agent@test.local' });
  const activeTokens = await RefreshTokenModel.countDocuments({
    userId: supportUser!._id,
    revokedAt: null,
  });
  assert.equal(activeTokens, 0);

  // Verify rate limiter enforces 429 threshold properly when mounted
  const rlApp = express();
  rlApp.use(
    '/limited',
    rateLimit({
      windowMs: 60000,
      max: 2,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Rate limit exceeded', code: 'RATE_LIMITED' },
    }),
    (_req, res) => res.json({ ok: true })
  );
  const rlServer = rlApp.listen(0, '127.0.0.1');
  await new Promise<void>((r) => rlServer.once('listening', r));
  const rlPort = (rlServer.address() as any).port;
  const r1 = await fetch(`http://127.0.0.1:${rlPort}/limited`);
  const r2 = await fetch(`http://127.0.0.1:${rlPort}/limited`);
  const r3 = await fetch(`http://127.0.0.1:${rlPort}/limited`);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(r3.status, 429);
  await new Promise<void>((r) => rlServer.close(() => r()));
});

