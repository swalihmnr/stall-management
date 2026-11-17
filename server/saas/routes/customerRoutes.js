import express from 'express';
import {
  CustomerModel,
  PlanModel,
  SubscriptionModel,
  PaymentModel,
  CouponModel,
} from '../db.js';
import { registerCustomer, loginCustomer } from '../services/authService.js';
import {
  evaluateSubscriptionStatus,
  cancelSubscription,
} from '../services/subscriptionService.js';
import {
  createCheckoutOrder,
  verifyAndCompletePayment,
  validateAndApplyCoupon,
  submitCustomerPayment,
} from '../services/paymentService.js';
import { requestEmailOtp, verifyEmailOtp } from '../services/emailVerificationService.js';
import { issueSignedEntitlement } from '../services/entitlementService.js';
import { customerAuthMiddleware } from '../middleware/customerAuth.js';

const router = express.Router();

// ── Customer Authentication ──────────────────────────────────────────────────

router.post('/register', async (req, res) => {
  try {
    const { name, ownerName, email, password, phone, businessName } = req.body;
    const result = await registerCustomer({
      name: name || ownerName,
      email,
      password,
      phone,
      businessName,
    });

    const entitlement = issueSignedEntitlement({
      customerId: result.customer.id,
      customerEmail: result.customer.email,
      businessName: result.customer.businessName,
      subscriptionId: result.subscription.id,
      planId: result.subscription.planId,
      planName: result.subscription.planName,
      status: 'active',
      features: ['all'],
      maxDevices: 5,
      currentPeriodEnd: result.subscription.currentPeriodEnd,
    });

    res.status(201).json({
      success: true,
      token: result.token,
      customer: {
        id: result.customer.id,
        name: result.customer.name,
        email: result.customer.email,
        businessName: result.customer.businessName,
      },
      subscription: result.subscription,
      entitlement,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    const result = await loginCustomer(email, password);
    res.json({
      success: true,
      token: result.token,
      customer: {
        id: result.customer.id,
        name: result.customer.name,
        email: result.customer.email,
        businessName: result.customer.businessName,
      },
    });
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
});

router.get('/me', customerAuthMiddleware, async (req, res) => {
  const customer = req.customer;
  const subscription = customer.subscriptionId
    ? await SubscriptionModel.findById(customer.subscriptionId)
    : null;

  res.json({
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      businessName: customer.businessName,
      status: customer.status,
    },
    subscription: subscription ? await evaluateSubscriptionStatus(subscription) : null,
  });
});

// ── Public Plan Catalog ──────────────────────────────────────────────────────

router.get('/plans', async (req, res) => {
  try {
    const plans = await PlanModel.find({ isActive: true, isArchived: false });
    res.json({ plans: plans.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0)) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Subscription Operations ──────────────────────────────────────────────────

router.get('/subscription', customerAuthMiddleware, async (req, res) => {
  try {
    if (!req.customer.subscriptionId) {
      return res.json({ subscription: null });
    }
    const sub = await SubscriptionModel.findById(req.customer.subscriptionId);
    if (!sub) return res.json({ subscription: null });

    const evaluated = await evaluateSubscriptionStatus(sub);
    const plan = await PlanModel.findById(evaluated.planId);

    res.json({
      subscription: evaluated,
      plan,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post(['/subscription/checkout', '/checkout/order'], customerAuthMiddleware, async (req, res) => {
  try {
    const { planId, billingInterval = 'monthly', couponCode = '' } = req.body;
    if (!planId) return res.status(400).json({ error: 'planId is required' });

    const order = await createCheckoutOrder({
      customer: req.customer,
      planId,
      billingInterval,
      couponCode,
    });

    res.json({
      success: true,
      order,
      finalAmount: order.amount,
      discount: order.discount,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/subscription/verify-payment', customerAuthMiddleware, async (req, res) => {
  try {
    const {
      orderId,
      razorpayPaymentId,
      razorpaySignature,
      planId,
      billingInterval = 'monthly',
      amount,
      couponCode,
    } = req.body;

    const payment = await verifyAndCompletePayment({
      customer: req.customer,
      orderId,
      razorpayPaymentId,
      razorpaySignature,
      planId,
      billingInterval,
      amount,
      couponCode,
    });

    // Generate new signed entitlement immediately
    const updatedSub = await SubscriptionModel.findById(req.customer.subscriptionId);
    const plan = await PlanModel.findById(planId);

    const signedEntitlement = issueSignedEntitlement({
      customerId: req.customer.id,
      customerEmail: req.customer.email,
      businessName: req.customer.businessName,
      subscriptionId: updatedSub.id,
      planId: plan.id,
      planName: plan.name,
      status: 'active',
      features: plan.features || [],
      maxDevices: plan.maxDevices || 1,
      currentPeriodEnd: updatedSub.currentPeriodEnd,
    });

    res.json({
      success: true,
      payment,
      subscription: updatedSub,
      entitlement: signedEntitlement,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/subscription/cancel', customerAuthMiddleware, async (req, res) => {
  try {
    const { reason = '' } = req.body;
    if (!req.customer.subscriptionId) {
      return res.status(400).json({ error: 'No active subscription found to cancel' });
    }
    const cancelled = await cancelSubscription(req.customer.subscriptionId, reason, req.customer);
    res.json({ success: true, subscription: cancelled });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Entitlement Verification Endpoint (for Offline Caching) ──────────────────

router.get('/entitlement', customerAuthMiddleware, async (req, res) => {
  try {
    let sub = null;
    if (req.customer.subscriptionId) {
      sub = await SubscriptionModel.findById(req.customer.subscriptionId);
      if (sub) sub = await evaluateSubscriptionStatus(sub);
    }

    const plan = sub ? await PlanModel.findById(sub.planId) : null;

    let entitlementStatus = 'active';
    if (!sub || sub.status === 'expired') entitlementStatus = 'read_only';
    else if (sub.status === 'past_due') entitlementStatus = 'grace_period';
    else if (sub.status === 'suspended') entitlementStatus = 'suspended';

    const signedEntitlement = issueSignedEntitlement({
      customerId: req.customer.id,
      customerEmail: req.customer.email,
      businessName: req.customer.businessName,
      subscriptionId: sub ? sub.id : 'no_sub',
      planId: plan ? plan.id : 'free_read_only',
      planName: plan ? plan.name : 'Read-Only Mode',
      status: entitlementStatus,
      features: plan ? plan.features : [],
      maxDevices: plan ? plan.maxDevices : 1,
      currentPeriodEnd: sub ? sub.currentPeriodEnd : new Date().toISOString(),
      graceDays: 7,
    });

    res.json({ entitlement: signedEntitlement });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Customer Payment History ─────────────────────────────────────────────────

router.get('/payments', customerAuthMiddleware, async (req, res) => {
  try {
    const payments = await PaymentModel.find({ customerId: req.customer.id });
    res.json({ payments: payments.reverse() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Device Registration ──────────────────────────────────────────────────────

router.post('/devices/register', customerAuthMiddleware, async (req, res) => {
  try {
    const { deviceId, deviceName, platform = 'web' } = req.body;
    if (!deviceId) return res.status(400).json({ error: 'deviceId is required' });

    const devices = req.customer.devices || [];
    const existingIdx = devices.findIndex((d) => d.deviceId === deviceId);

    const now = new Date().toISOString();
    if (existingIdx !== -1) {
      devices[existingIdx].lastActive = now;
      devices[existingIdx].deviceName = deviceName || devices[existingIdx].deviceName;
    } else {
      const sub = req.customer.subscriptionId ? await SubscriptionModel.findById(req.customer.subscriptionId) : null;
      const plan = sub ? await PlanModel.findById(sub.planId) : null;
      const maxAllowed = plan?.maxDevices || 2;
      if (devices.length >= maxAllowed) {
        return res.status(403).json({
          error: `Device limit reached. Your ${plan?.name || 'current'} plan allows up to ${maxAllowed} device(s).`,
          code: 'DEVICE_LIMIT_REACHED',
          maxDevices: maxAllowed,
        });
      }
      devices.push({
        deviceId,
        deviceName: deviceName || `${platform.toUpperCase()} Client`,
        platform,
        lastActive: now,
        registeredAt: now,
      });
    }

    await CustomerModel.updateById(req.customer.id, { devices });
    res.json({ success: true, devices });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Email Verification ───────────────────────────────────────────────────────

router.post('/verify-email/request-otp', customerAuthMiddleware, async (req, res) => {
  try {
    const cust = req.customer || req.user;
    const result = await requestEmailOtp(cust.id, cust.email);
    res.json(result);
  } catch (err) {
    res.status(429).json({ error: err.message });
  }
});

router.post('/verify-email/confirm-otp', customerAuthMiddleware, async (req, res) => {
  try {
    const { otp } = req.body;
    if (!otp) return res.status(400).json({ error: 'OTP is required' });
    const cust = req.customer || req.user;
    const result = await verifyEmailOtp(cust.id, String(otp));
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Customer Payment Submission ──────────────────────────────────────────────

router.post('/payments/submit', customerAuthMiddleware, async (req, res) => {
  try {
    const { planId, billingInterval, transactionReference, proofNote, paymentMethod } = req.body;
    if (!planId) return res.status(400).json({ error: 'planId is required' });
    if (!transactionReference) return res.status(400).json({ error: 'transactionReference is required' });

    const cust = req.customer || req.user;
    const customer = await CustomerModel.findById(cust.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const result = await submitCustomerPayment({
      customer,
      planId,
      billingInterval: billingInterval || 'monthly',
      transactionReference,
      proofNote,
      paymentMethod: paymentMethod || 'upi_manual',
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/payments/status', customerAuthMiddleware, async (req, res) => {
  try {
    const cust = req.customer || req.user;
    const payments = await PaymentModel.find({ customerId: cust.id });
    // Return most recent payment
    const sorted = payments.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ success: true, payments: sorted.slice(0, 10) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;


