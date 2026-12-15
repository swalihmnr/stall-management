import crypto from 'crypto';
import { Types } from 'mongoose';
import { env } from '../config/env.js';
import {
  PaymentModel,
  SubscriptionModel,
  PlanModel,
  CouponModel,
  ShopModel,
  UserModel,
} from '../models/index.js';
import { activateSubscriptionPlan } from './subscriptionService.js';
import { logAuditEvent } from './auditService.js';
import { HttpError } from '../middleware/errorHandler.js';
import { cacheService } from './cacheService.js';
import { sendPaymentNotificationOnce } from './emailService.js';
import { EmailTemplates } from './emailTemplates.js';

export async function computePayableAmount(params: {
  planId: string;
  billingInterval: 'monthly' | 'yearly';
  couponCode?: string;
}) {
  const plan = await PlanModel.findById(params.planId);
  if (!plan || !plan.isActive || plan.isArchived) {
    throw new HttpError(404, 'Selected subscription plan is unavailable', 'PLAN_UNAVAILABLE');
  }

  const basePrice = params.billingInterval === 'yearly' ? plan.pricing.yearly : plan.pricing.monthly;
  if (basePrice <= 0) {
    return { plan, basePrice: 0, discountAmount: 0, finalAmount: 0, appliedCoupon: null };
  }

  let discountAmount = 0;
  let appliedCoupon: string | null = null;

  if (params.couponCode && params.couponCode.trim()) {
    const code = params.couponCode.trim().toUpperCase();
    const coupon = await CouponModel.findOne({ code, isActive: true });
    if (!coupon) {
      throw new HttpError(400, 'Invalid or inactive coupon code', 'INVALID_COUPON');
    }

    const now = new Date();
    if (coupon.validFrom && now < coupon.validFrom) {
      throw new HttpError(400, 'Coupon is not yet active', 'COUPON_NOT_ACTIVE');
    }
    if (coupon.validUntil && now > coupon.validUntil) {
      throw new HttpError(400, 'Coupon has expired', 'COUPON_EXPIRED');
    }
    if (coupon.maxUses !== null && coupon.currentUses >= coupon.maxUses) {
      throw new HttpError(400, 'Coupon usage limit reached', 'COUPON_LIMIT_REACHED');
    }
    if (
      coupon.applicablePlanSlugs.length > 0 &&
      !coupon.applicablePlanSlugs.includes(plan.slug)
    ) {
      throw new HttpError(400, 'Coupon is not valid for this plan', 'COUPON_INAPPLICABLE');
    }

    discountAmount =
      coupon.discountType === 'percentage'
        ? Math.round((basePrice * coupon.discountValue) / 100)
        : Math.min(basePrice, coupon.discountValue);
    appliedCoupon = code;
  }

  return {
    plan,
    basePrice,
    discountAmount,
    finalAmount: Math.max(0, basePrice - discountAmount),
    appliedCoupon,
  };
}

/**
 * Initiates a Razorpay order + pending payment intent (idempotent on idempotencyKey).
 * Does NOT activate the subscription.
 */
export async function initiateGatewayCheckout(params: {
  userId: Types.ObjectId | string;
  shopId: string;
  planId: string;
  billingInterval: 'monthly' | 'yearly';
  couponCode?: string;
  idempotencyKey?: string;
}) {
  if (!env.razorpayKeySecret || !env.razorpayKeyId) {
    throw new HttpError(
      503,
      'Online Razorpay gateway credentials are not configured on this server. Please submit a manual UPI/bank payment for verification.',
      'GATEWAY_NOT_CONFIGURED'
    );
  }

  if (params.idempotencyKey) {
    const existing = await PaymentModel.findOne({ idempotencyKey: params.idempotencyKey });
    if (existing) {
      return {
        payment: existing,
        orderId: existing.gatewayOrderId,
        amount: existing.amount,
        currency: existing.currency,
        razorpayKeyId: env.razorpayKeyId,
        idempotentReplay: true,
      };
    }
  }

  const sub = await SubscriptionModel.findOne({ shopId: new Types.ObjectId(params.shopId) });
  if (!sub) throw new HttpError(404, 'Shop subscription record missing', 'SUBSCRIPTION_NOT_FOUND');

  const pricing = await computePayableAmount({
    planId: params.planId,
    billingInterval: params.billingInterval,
    couponCode: params.couponCode,
  });

  if (pricing.finalAmount <= 0) {
    throw new HttpError(400, 'Cannot initiate paid checkout for a zero-amount plan', 'FREE_PLAN_NO_CHECKOUT');
  }

  const orderId = `order_${crypto.randomBytes(8).toString('hex')}`;
  const receiptNumber = `ORD-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const payment = await PaymentModel.create({
    userId: new Types.ObjectId(String(params.userId)),
    shopId: sub.shopId,
    subscriptionId: sub._id,
    planId: pricing.plan._id,
    planName: pricing.plan.name,
    billingInterval: params.billingInterval,
    amount: pricing.finalAmount,
    discountAmount: pricing.discountAmount,
    couponCode: pricing.appliedCoupon,
    currency: pricing.plan.pricing.currency || 'INR',
    method: 'razorpay',
    status: 'pending',
    idempotencyKey: params.idempotencyKey || undefined,
    gatewayOrderId: orderId,
    transactionReference: `PENDING_${orderId}`,
    receiptNumber,
    recordedBy: 'system',
  });

  return {
    payment,
    orderId,
    amount: pricing.finalAmount,
    discountAmount: pricing.discountAmount,
    currency: payment.currency,
    razorpayKeyId: env.razorpayKeyId,
    idempotentReplay: false,
  };
}

/**
 * Verifies Razorpay checkout signature strictly with RAZORPAY_KEY_SECRET (never trusts client status).
 * Idempotent if gatewayPaymentId was already verified.
 */
export async function verifyGatewayCheckout(params: {
  userId: string;
  shopId: string;
  orderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  if (!env.razorpayKeySecret) {
    throw new HttpError(503, 'Razorpay secret not configured on server', 'GATEWAY_NOT_CONFIGURED');
  }

  // Idempotency guard: if this exact gatewayPaymentId was already processed cleanly, return existing state
  const alreadyProcessed = await PaymentModel.findOne({ gatewayPaymentId: params.razorpayPaymentId });
  if (alreadyProcessed && (alreadyProcessed.status === 'successful' || alreadyProcessed.status === 'approved')) {
    if (alreadyProcessed.userId.toString() !== params.userId) {
      throw new HttpError(403, 'Forbidden: Payment belongs to another user', 'FORBIDDEN');
    }
    const sub = await SubscriptionModel.findById(alreadyProcessed.subscriptionId);
    return { payment: alreadyProcessed, subscription: sub, idempotentReplay: true };
  }

  const payment = await PaymentModel.findOne({
    gatewayOrderId: params.orderId,
    shopId: new Types.ObjectId(params.shopId),
    userId: new Types.ObjectId(params.userId),
  });
  if (!payment) {
    throw new HttpError(404, 'Matching checkout order not found', 'ORDER_NOT_FOUND');
  }

  const expectedSignature = crypto
    .createHmac('sha256', env.razorpayKeySecret)
    .update(`${params.orderId}|${params.razorpayPaymentId}`)
    .digest('hex');

  const sigOk =
    expectedSignature.length === params.razorpaySignature.length &&
    crypto.timingSafeEqual(
      Buffer.from(expectedSignature, 'utf8'),
      Buffer.from(params.razorpaySignature, 'utf8')
    );

  if (!sigOk) {
    payment.status = 'failed';
    await payment.save();
    throw new HttpError(400, 'Invalid Razorpay cryptographic signature', 'INVALID_PAYMENT_SIGNATURE');
  }

  payment.gatewayPaymentId = params.razorpayPaymentId;
  payment.gatewaySignature = params.razorpaySignature;
  payment.transactionReference = params.razorpayPaymentId;
  payment.status = 'successful';
  await payment.save();

  if (payment.couponCode) {
    await CouponModel.updateOne({ code: payment.couponCode }, { $inc: { currentUses: 1 } });
  }

  const activated = await activateSubscriptionPlan({
    subscriptionId: payment.subscriptionId,
    planId: payment.planId,
    billingInterval: payment.billingInterval,
    actor: 'razorpay_checkout',
    paymentId: payment._id,
    note: `Activated via verified Razorpay payment ${params.razorpayPaymentId}`,
  });

  await cacheService.invalidatePaymentCache(payment.userId.toString());
  const customer = await UserModel.findById(payment.userId).select('name email');
  if (customer?.email) {
    await sendPaymentNotificationOnce(
      payment._id,
      'payment_confirmed',
      customer.email,
      EmailTemplates.paymentConfirmation({
        customerName: customer.name,
        receiptNumber: payment.receiptNumber,
        amount: payment.amount,
        currency: payment.currency,
        planName: payment.planName,
        reference: payment.transactionReference,
      })
    );
  }

  return {
    payment,
    subscription: activated.subscription,
    license: activated.license,
    entitlement: activated.entitlement,
    idempotentReplay: false,
  };
}

/**
 * Verifies signed Razorpay webhook payload using raw request bytes and RAZORPAY_WEBHOOK_SECRET.
 * Ensures idempotent processing via webhookEventId + gatewayPaymentId.
 */
export async function processRazorpayWebhook(params: {
  rawBody: Buffer;
  signatureHeader: string;
  eventIdHeader?: string;
}) {
  if (!env.razorpayWebhookSecret) {
    throw new HttpError(503, 'RAZORPAY_WEBHOOK_SECRET not configured', 'WEBHOOK_NOT_CONFIGURED');
  }

  const expected = crypto
    .createHmac('sha256', env.razorpayWebhookSecret)
    .update(params.rawBody)
    .digest('hex');

  const sig = params.signatureHeader || '';
  const valid =
    expected.length === sig.length &&
    crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sig, 'utf8'));

  if (!valid) {
    throw new HttpError(400, 'Invalid webhook HMAC signature', 'INVALID_WEBHOOK_SIGNATURE');
  }

  const payload = JSON.parse(params.rawBody.toString('utf8'));
  const eventType: string = payload?.event || '';
  const entity = payload?.payload?.payment?.entity;
  const eventId = params.eventIdHeader || `${eventType}_${entity?.id || Date.now()}`;

  // Webhook event idempotency check
  const existingByEvent = await PaymentModel.findOne({ webhookEventId: eventId });
  if (existingByEvent) {
    return { handled: true, duplicate: true, eventType };
  }

  if (eventType === 'payment.captured' && entity?.order_id && entity?.id) {
    const payment = await PaymentModel.findOne({ gatewayOrderId: entity.order_id });
    if (!payment) {
      return { handled: false, reason: 'order_not_found' };
    }

    if (payment.status === 'successful' || payment.status === 'approved') {
      payment.webhookVerified = true;
      payment.webhookEventId = eventId;
      await payment.save();
      return { handled: true, duplicate: true, eventType };
    }

    payment.gatewayPaymentId = entity.id;
    payment.transactionReference = entity.id;
    payment.status = 'successful';
    payment.webhookVerified = true;
    payment.webhookEventId = eventId;
    await payment.save();

    await activateSubscriptionPlan({
      subscriptionId: payment.subscriptionId,
      planId: payment.planId,
      billingInterval: payment.billingInterval,
      actor: 'razorpay_webhook',
      paymentId: payment._id,
      note: `Activated via verified webhook event ${eventId}`,
    });

    await cacheService.invalidatePaymentCache(payment.userId.toString());
    const customer = await UserModel.findById(payment.userId).select('name email');
    if (customer?.email) {
      await sendPaymentNotificationOnce(
        payment._id,
        'payment_confirmed',
        customer.email,
        EmailTemplates.paymentConfirmation({
          customerName: customer.name,
          receiptNumber: payment.receiptNumber,
          amount: payment.amount,
          currency: payment.currency,
          planName: payment.planName,
          reference: payment.transactionReference,
        })
      );
    }

    return { handled: true, duplicate: false, eventType };
  }

  if (eventType === 'payment.failed' && entity?.order_id) {
    const payment = await PaymentModel.findOne({ gatewayOrderId: entity.order_id });
    if (payment && payment.status === 'pending') {
      payment.status = 'failed';
      payment.webhookEventId = eventId;
      await payment.save();
      await cacheService.invalidatePaymentCache(payment.userId.toString());
      const customer = await UserModel.findById(payment.userId).select('name email');
      if (customer?.email) {
        await sendPaymentNotificationOnce(
          payment._id,
          'payment_failed',
          customer.email,
          EmailTemplates.paymentFailure({
            customerName: customer.name,
            planName: payment.planName,
            amount: payment.amount,
            currency: payment.currency,
            reason: 'Gateway payment failed',
          })
        );
      }
    }
    return { handled: true, duplicate: false, eventType };
  }

  return { handled: true, ignored: true, eventType };
}

/**
 * Customer manual payment submission workflow (UPI / Bank Transfer / Cash).
 * Never activates subscription until reviewed and approved by Admin.
 */
export async function submitManualPayment(params: {
  userId: string;
  shopId: string;
  planId: string;
  billingInterval: 'monthly' | 'yearly';
  transactionReference: string;
  method: 'upi_manual' | 'manual_bank_transfer' | 'cash';
  proofNote?: string;
  couponCode?: string;
  idempotencyKey?: string;
}) {
  const txRef = params.transactionReference.trim();
  if (txRef.length < 3) {
    throw new HttpError(400, 'Transaction reference must be at least 3 characters', 'INVALID_TX_REF');
  }

  if (params.idempotencyKey) {
    const replay = await PaymentModel.findOne({ idempotencyKey: params.idempotencyKey });
    if (replay) {
      return { payment: replay, idempotentReplay: true };
    }
  }

  const sub = await SubscriptionModel.findOne({ shopId: new Types.ObjectId(params.shopId) });
  if (!sub) throw new HttpError(404, 'Subscription not found for shop', 'SUBSCRIPTION_NOT_FOUND');

  // Prevent multiple simultaneous pending submissions on same shop
  const pending = await PaymentModel.findOne({
    shopId: sub.shopId,
    status: { $in: ['submitted', 'under_review'] },
  });
  if (pending) {
    throw new HttpError(
      400,
      'This shop already has a submitted payment awaiting admin review.',
      'PAYMENT_ALREADY_PENDING'
    );
  }

  const pricing = await computePayableAmount({
    planId: params.planId,
    billingInterval: params.billingInterval,
    couponCode: params.couponCode,
  });

  if (pricing.finalAmount <= 0) {
    throw new HttpError(400, 'Free plans do not require payment submission', 'FREE_PLAN_SELECTED');
  }

  const receiptNumber = `SUB-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const payment = await PaymentModel.create({
    userId: new Types.ObjectId(params.userId),
    shopId: sub.shopId,
    subscriptionId: sub._id,
    planId: pricing.plan._id,
    planName: pricing.plan.name,
    billingInterval: params.billingInterval,
    amount: pricing.finalAmount,
    discountAmount: pricing.discountAmount,
    couponCode: pricing.appliedCoupon,
    currency: pricing.plan.pricing.currency || 'INR',
    method: params.method,
    status: 'submitted',
    idempotencyKey: params.idempotencyKey || undefined,
    transactionReference: txRef,
    receiptNumber,
    recordedBy: 'customer',
    proofNote: params.proofNote?.trim() || null,
  });

  const prev = sub.status;
  sub.status = 'payment_submitted';
  sub.pendingPlanId = pricing.plan._id;
  sub.pendingBillingInterval = params.billingInterval;
  sub.history.push({
    action: 'PAYMENT_SUBMITTED',
    timestamp: new Date(),
    actor: 'customer',
    note: `Customer submitted ${params.method} reference ${txRef} for ${pricing.plan.name}`,
    fromStatus: prev,
    toStatus: 'payment_submitted',
  });
  await sub.save();

  return { payment, subscription: sub, idempotentReplay: false };
}

export async function approveSubmittedPayment(params: {
  paymentId: string;
  adminId: string;
  adminEmail: string;
  adminRole: string;
  ipAddress?: string;
}) {
  const payment = await PaymentModel.findById(params.paymentId);
  if (!payment) throw new HttpError(404, 'Payment record not found', 'PAYMENT_NOT_FOUND');

  // Idempotency: if already approved, throw or return clean message without double-extending!
  if (payment.status === 'approved' || payment.status === 'successful') {
    throw new HttpError(409, 'Payment has already been approved', 'ALREADY_APPROVED');
  }

  if (payment.status !== 'submitted' && payment.status !== 'under_review') {
    throw new HttpError(
      400,
      `Cannot approve payment in status '${payment.status}'`,
      'INVALID_PAYMENT_STATE'
    );
  }

  // Ensure approver is not the payment owner
  if (payment.userId.toString() === params.adminId) {
    throw new HttpError(403, 'Administrators cannot approve their own personal payment', 'SELF_APPROVAL_DENIED');
  }

  payment.status = 'approved';
  payment.reviewedByAdminId = new Types.ObjectId(params.adminId);
  payment.reviewedAt = new Date();
  await payment.save();

  if (payment.couponCode) {
    await CouponModel.updateOne({ code: payment.couponCode }, { $inc: { currentUses: 1 } });
  }

  const activated = await activateSubscriptionPlan({
    subscriptionId: payment.subscriptionId,
    planId: payment.planId,
    billingInterval: payment.billingInterval,
    actor: params.adminEmail,
    paymentId: payment._id,
    note: `Approved payment ${payment.receiptNumber} (${payment.transactionReference})`,
  });

  await logAuditEvent({
    actorId: params.adminId,
    actorEmail: params.adminEmail,
    actorRole: params.adminRole,
    action: 'PAYMENT_APPROVED',
    targetType: 'payment',
    targetId: payment._id.toString(),
    targetLabel: `${payment.receiptNumber} — ₹${payment.amount}`,
    details: {
      shopId: payment.shopId.toString(),
      planId: payment.planId.toString(),
      transactionReference: payment.transactionReference,
    },
    ipAddress: params.ipAddress,
  });

  await cacheService.invalidatePaymentCache(payment.userId.toString());
  const approvedCustomer = await UserModel.findById(payment.userId).select('name email');
  if (approvedCustomer?.email) {
    await sendPaymentNotificationOnce(
      payment._id,
      'payment_confirmed',
      approvedCustomer.email,
      EmailTemplates.paymentConfirmation({
        customerName: approvedCustomer.name,
        receiptNumber: payment.receiptNumber,
        amount: payment.amount,
        currency: payment.currency,
        planName: payment.planName,
        reference: payment.transactionReference,
      })
    );
  }

  return { payment, ...activated };
}

export async function rejectSubmittedPayment(params: {
  paymentId: string;
  adminId: string;
  adminEmail: string;
  adminRole: string;
  rejectionReason: string;
  ipAddress?: string;
}) {
  const reason = params.rejectionReason?.trim() || '';
  if (reason.length < 5) {
    throw new HttpError(400, 'Rejection reason must be at least 5 characters', 'INVALID_REASON');
  }

  const payment = await PaymentModel.findById(params.paymentId);
  if (!payment) throw new HttpError(404, 'Payment record not found', 'PAYMENT_NOT_FOUND');

  if (payment.status !== 'submitted' && payment.status !== 'under_review') {
    throw new HttpError(
      400,
      `Cannot reject payment in status '${payment.status}'`,
      'INVALID_PAYMENT_STATE'
    );
  }

  payment.status = 'rejected';
  payment.rejectionReason = reason;
  payment.reviewedByAdminId = new Types.ObjectId(params.adminId);
  payment.reviewedAt = new Date();
  await payment.save();

  const sub = await SubscriptionModel.findById(payment.subscriptionId);
  if (sub) {
    const prev = sub.status;
    sub.status = sub.planSlug === 'free' ? 'active' : 'rejected';
    sub.pendingPlanId = null;
    sub.pendingBillingInterval = null;
    sub.rejectionReason = reason;
    sub.history.push({
      action: 'PAYMENT_REJECTED',
      timestamp: new Date(),
      actor: params.adminEmail,
      note: `Payment ${payment.receiptNumber} rejected: ${reason}`,
      fromStatus: prev,
      toStatus: sub.status,
    });
    await sub.save();
  }

  await logAuditEvent({
    actorId: params.adminId,
    actorEmail: params.adminEmail,
    actorRole: params.adminRole,
    action: 'PAYMENT_REJECTED',
    targetType: 'payment',
    targetId: payment._id.toString(),
    targetLabel: `${payment.receiptNumber} — ₹${payment.amount}`,
    details: { reason, shopId: payment.shopId.toString() },
    ipAddress: params.ipAddress,
  });

  await cacheService.invalidatePaymentCache(payment.userId.toString());
  const rejectedCustomer = await UserModel.findById(payment.userId).select('name email');
  if (rejectedCustomer?.email) {
    await sendPaymentNotificationOnce(
      payment._id,
      'payment_failed',
      rejectedCustomer.email,
      EmailTemplates.paymentFailure({
        customerName: rejectedCustomer.name,
        planName: payment.planName,
        amount: payment.amount,
        currency: payment.currency,
        reason,
      })
    );
  }

  return { payment, subscription: sub };
}

export async function recordAdminManualPayment(params: {
  userId: string;
  shopId: string;
  planId: string;
  billingInterval: 'monthly' | 'yearly';
  amount: number;
  method: 'cash' | 'manual_bank_transfer' | 'upi_manual';
  transactionReference?: string;
  notes?: string;
  adminId: string;
  adminEmail: string;
  adminRole: string;
  ipAddress?: string;
}) {
  const shop = await ShopModel.findById(params.shopId);
  if (!shop) throw new HttpError(404, 'Shop not found', 'SHOP_NOT_FOUND');
  if (shop.ownerId.toString() !== params.userId) {
    throw new HttpError(400, 'Shop does not belong to specified user', 'SHOP_OWNER_MISMATCH');
  }

  const user = await UserModel.findById(params.userId);
  if (!user) throw new HttpError(404, 'User not found', 'USER_NOT_FOUND');

  const plan = await PlanModel.findById(params.planId);
  if (!plan) throw new HttpError(404, 'Plan not found', 'PLAN_NOT_FOUND');

  const sub = await SubscriptionModel.findOne({ shopId: shop._id });
  if (!sub) throw new HttpError(404, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND');

  const receiptNumber = `MAN-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const txRef = params.transactionReference?.trim() || `MANUAL_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;

  const payment = await PaymentModel.create({
    userId: user._id,
    shopId: shop._id,
    subscriptionId: sub._id,
    planId: plan._id,
    planName: plan.name,
    billingInterval: params.billingInterval,
    amount: params.amount,
    currency: plan.pricing.currency || 'INR',
    method: params.method,
    status: 'successful',
    transactionReference: txRef,
    receiptNumber,
    recordedBy: 'admin',
    recordedByAdminId: new Types.ObjectId(params.adminId),
    reviewedByAdminId: new Types.ObjectId(params.adminId),
    reviewedAt: new Date(),
    notes: params.notes || null,
  });

  const activated = await activateSubscriptionPlan({
    subscriptionId: sub._id,
    planId: plan._id,
    billingInterval: params.billingInterval,
    actor: params.adminEmail,
    paymentId: payment._id,
    note: `Manual admin payment ${receiptNumber}`,
  });

  await logAuditEvent({
    actorId: params.adminId,
    actorEmail: params.adminEmail,
    actorRole: params.adminRole,
    action: 'MANUAL_PAYMENT_RECORDED',
    targetType: 'payment',
    targetId: payment._id.toString(),
    targetLabel: `${shop.name} — ₹${params.amount}`,
    details: { receiptNumber, planId: plan._id.toString(), method: params.method },
    ipAddress: params.ipAddress,
  });

  await cacheService.invalidatePaymentCache(user._id.toString());

  return { payment, ...activated };
}

