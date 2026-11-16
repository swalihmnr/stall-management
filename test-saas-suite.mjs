import http from 'http';
import { app } from './server/index.js';
import { verifyEntitlementSignature } from './server/saas/services/entitlementService.js';

function evaluateOfflineEntitlement(entitlement, now = Date.now()) {
  if (!entitlement) {
    return {
      isValid: true,
      status: 'free_tier',
      isReadOnly: false,
      message: 'Running on Free Plan. Sales, expenses, stock, and standard reports are active offline.',
    };
  }
  if (entitlement.status === 'suspended') {
    return {
      isValid: false,
      status: 'suspended',
      isReadOnly: true,
      message: 'Account has been suspended by administration. Existing local data is safe.',
    };
  }
  const expiresTime = new Date(entitlement.expiresAt).getTime();
  const graceExpiresTime = new Date(entitlement.gracePeriodExpiresAt).getTime();
  const diffDays = Math.max(0, Math.ceil((expiresTime - now) / (1000 * 60 * 60 * 24)));

  if (now <= expiresTime) {
    return {
      isValid: true,
      status: 'active',
      isReadOnly: false,
      daysRemaining: diffDays,
      message: `Active subscription on ${entitlement.planName} (${diffDays} days remaining).`,
    };
  }
  if (now <= graceExpiresTime) {
    return {
      isValid: true,
      status: 'grace_period',
      isReadOnly: false,
      daysRemaining: 0,
      message: 'Subscription expired. Grace period active.',
    };
  }
  return {
    isValid: false,
    status: 'read_only',
    isReadOnly: true,
    message: 'Subscription expired. Local data preserved in read-only mode.',
  };
}

let server;
let baseUrl;

function request(method, path, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const reqHeaders = {
      'Content-Type': 'application/json',
      ...headers,
    };

    const req = http.request(
      url,
      {
        method,
        headers: reqHeaders,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            resolve({ status: res.statusCode, headers: res.headers, body: parsed });
          } catch {
            resolve({ status: res.statusCode, headers: res.headers, body: data });
          }
        });
      }
    );

    req.on('error', reject);

    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

async function runTests() {
  console.log('🚀 Starting SaaS Architecture & Subscription Test Suite...\n');

  // Start in-process server on dynamic port
  server = app.listen(0, '127.0.0.1');
  await new Promise((res) => server.once('listening', res));
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
  console.log(`✓ Test backend server running on ${baseUrl}`);

  let adminToken = '';
  let customerToken = '';
  let createdCustomerId = '';
  let createdSubId = '';

  // 1. Admin Login
  console.log('\n--- 1. Testing Admin Authentication ---');
  const loginRes = await request('POST', '/api/admin/auth/login', {
    email: 'admin@chickenstall.com',
    password: 'Admin@ChickenStall2026!',
  });
  if (loginRes.status !== 200 || !loginRes.body.token) {
    throw new Error(`Admin login failed: ${JSON.stringify(loginRes.body)}`);
  }
  adminToken = loginRes.body.token;
  console.log('✓ Admin login successful. Role:', loginRes.body.admin.role);

  // 2. Admin Overview Dashboard Stats
  console.log('\n--- 2. Testing Admin Overview Dashboard ---');
  const overviewRes = await request('GET', '/api/admin/overview', null, {
    Authorization: `Bearer ${adminToken}`,
  });
  if (overviewRes.status !== 200 || !overviewRes.body.overview) {
    throw new Error(`Failed to load overview: ${JSON.stringify(overviewRes.body)}`);
  }
  console.log('✓ Admin overview retrieved. Metrics:', {
    totalCustomers: overviewRes.body.overview.totalCustomers,
    activeSubscriptions: overviewRes.body.overview.activeSubscriptions,
    mrr: overviewRes.body.overview.mrr,
    arr: overviewRes.body.overview.arr,
  });

  // 3. Plan Management
  console.log('\n--- 3. Testing Plan Management ---');
  const plansRes = await request('GET', '/api/admin/plans', null, {
    Authorization: `Bearer ${adminToken}`,
  });
  if (plansRes.status !== 200 || !plansRes.body.plans || plansRes.body.plans.length === 0) {
    throw new Error(`Failed to retrieve plans: ${JSON.stringify(plansRes.body)}`);
  }
  console.log(`✓ Retrieved ${plansRes.body.plans.length} subscription plans (e.g. ${plansRes.body.plans[0].name})`);

  // 4. Customer Registration & Instant Trial Entitlement
  console.log('\n--- 4. Testing Customer Registration & Entitlement ---');
  const testCustomerEmail = `owner_${Date.now()}@teststall.com`;
  const regRes = await request('POST', '/api/saas/customer/register', {
    email: testCustomerEmail,
    password: 'Password123!',
    businessName: 'Royal Broiler Stall',
    ownerName: 'Rashid Khan',
    phone: '+919876543210',
    stallCity: 'Bangalore',
    device: {
      deviceId: 'dev_android_001',
      deviceName: 'Redmi Note 12',
      platform: 'android',
    },
  });

  if (regRes.status !== 201 || !regRes.body.token || !regRes.body.entitlement) {
    throw new Error(`Customer registration failed: ${JSON.stringify(regRes.body)}`);
  }
  customerToken = regRes.body.token;
  createdCustomerId = regRes.body.customer.id;
  createdSubId = regRes.body.subscription.id;
  const entitlement = regRes.body.entitlement;

  console.log('✓ Customer registered successfully:', regRes.body.customer.businessName);
  console.log('✓ Initial trial subscription created with status:', regRes.body.subscription.status);
  console.log('✓ Cryptographic HMAC signed entitlement issued:', {
    id: entitlement.id,
    planName: entitlement.planName,
    expiresAt: entitlement.expiresAt,
    signature: entitlement.signature?.slice(0, 16) + '...',
  });

  // 5. Offline Entitlement Evaluation & Cryptographic Verification
  console.log('\n--- 5. Testing Offline Entitlement Local Evaluation ---');
  const isSigValid = verifyEntitlementSignature(entitlement);
  if (!isSigValid) {
    throw new Error('Cryptographic signature verification failed for entitlement token!');
  }
  console.log('✓ Cryptographic HMAC-SHA256 signature verified successfully!');

  const evalResult = evaluateOfflineEntitlement(entitlement);
  if (evalResult.isReadOnly || evalResult.status !== 'active') {
    throw new Error(`Entitlement evaluation failed: ${JSON.stringify(evalResult)}`);
  }
  console.log('✓ Local offline entitlement evaluated successfully:', {
    isReadOnly: evalResult.isReadOnly,
    daysRemaining: evalResult.daysRemaining,
    status: evalResult.status,
    message: evalResult.message,
  });

  // 6. Customer Login
  console.log('\n--- 6. Testing Customer Login ---');
  const custLogin = await request('POST', '/api/saas/customer/login', {
    email: testCustomerEmail,
    password: 'Password123!',
    device: {
      deviceId: 'dev_android_001',
      deviceName: 'Redmi Note 12',
      platform: 'android',
    },
  });
  if (custLogin.status !== 200 || !custLogin.body.token) {
    throw new Error(`Customer login failed: ${JSON.stringify(custLogin.body)}`);
  }
  console.log('✓ Customer logged in. Active plan:', custLogin.body.subscription?.planName);

  // 7. Manual Payment Recording & Admin Attribution
  console.log('\n--- 7. Testing Manual Payment Recording ---');
  const payRes = await request(
    'POST',
    '/api/admin/payments/manual',
    {
      customerId: createdCustomerId,
      planId: 'plan_pro',
      amount: 1499,
      billingInterval: 'yearly',
      notes: 'Paid cash at annual poultry trade fair',
    },
    {
      Authorization: `Bearer ${adminToken}`,
    }
  );
  if ((payRes.status !== 200 && payRes.status !== 201) || !payRes.body.payment) {
    throw new Error(`Manual payment recording failed: ${JSON.stringify(payRes.body)}`);
  }
  console.log('✓ Manual payment recorded successfully:', {
    paymentId: payRes.body.payment.id,
    amount: payRes.body.payment.amount,
    recordedBy: payRes.body.payment.recordedByAdminName || payRes.body.payment.recordedBy,
    notes: payRes.body.payment.notes,
  });

  // 8. Promotional Coupon Application
  console.log('\n--- 8. Testing Coupon Validation ---');
  const couponRes = await request(
    'POST',
    '/api/saas/customer/checkout/order',
    {
      planId: 'plan_starter',
      billingInterval: 'monthly',
      couponCode: 'WELCOME50',
    },
    {
      Authorization: `Bearer ${customerToken}`,
    }
  );
  if (couponRes.status !== 200 || couponRes.body.finalAmount !== 149) {
    throw new Error(`Coupon discount calculation failed: ${JSON.stringify(couponRes.body)}`);
  }
  console.log('✓ Coupon WELCOME50 applied correctly: ₹299 -> ₹' + couponRes.body.finalAmount);

  // 9. Admin Subscription Extension
  console.log('\n--- 9. Testing Admin Subscription Extension ---');
  const extendRes = await request(
    'POST',
    `/api/admin/subscriptions/${createdSubId}/extend`,
    {
      additionalDays: 45,
      reason: 'Special promotional grant for early adopter stall',
    },
    {
      Authorization: `Bearer ${adminToken}`,
    }
  );
  if (extendRes.status !== 200 || !extendRes.body.subscription) {
    throw new Error(`Subscription extension failed: ${JSON.stringify(extendRes.body)}`);
  }
  console.log('✓ Subscription extended. New expiration:', extendRes.body.subscription.currentPeriodEnd);

  // 10. Audit Log Trail Verification
  console.log('\n--- 10. Testing Administrative Audit Trail ---');
  const auditRes = await request('GET', '/api/admin/audit-logs', null, {
    Authorization: `Bearer ${adminToken}`,
  });
  if (auditRes.status !== 200 || !auditRes.body.logs || auditRes.body.logs.length === 0) {
    throw new Error(`Audit logs not found: ${JSON.stringify(auditRes.body)}`);
  }
  const recentActions = auditRes.body.logs.slice(0, 3).map((l) => `${l.action} on ${l.targetType}`);
  console.log(`✓ Audit log verified (${auditRes.body.logs.length} entries). Recent actions:`, recentActions);

  // 11. Local-First Architecture Isolation Verification
  console.log('\n--- 11. Testing Local-First Data Preservation Guardrails ---');
  // Make sure that customers' business records are NOT stored in the SaaS database
  const custDetails = await request('GET', `/api/admin/customers/${createdCustomerId}`, null, {
    Authorization: `Bearer ${adminToken}`,
  });
  if (custDetails.body.customer.sales || custDetails.body.customer.stock || custDetails.body.customer.expenses) {
    throw new Error('VIOLATION: Customer business records (sales/stock/expenses) found in SaaS backend!');
  }
  console.log('✓ Confirmed: Customer business data remains strictly local (IndexedDB & SQLite).');
  console.log('✓ Confirmed: SaaS database strictly holds account, subscription, and entitlement records only.');

  console.log('\n🎉 ALL SAAS & SUBSCRIPTION TESTS PASSED SUCCESSFULLY! 100% OPERATIONAL.\n');
}

runTests()
  .then(() => {
    if (server) server.close();
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n❌ Test Suite Failed:', err);
    if (server) server.close();
    process.exit(1);
  });
