import crypto from 'crypto';
import {
  PaymentModel,
  SubscriptionModel,
  PlanModel,
  CouponModel,
  CustomerModel,
  SettingsRepo,
} from '../db.js';
import { changeSubscriptionPlan } from './subscriptionService.js';
import { logAdminAction } from './auditService.js';

const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'chickenstall_rzp_mock_secret';

/**
 * Validates a coupon code against a plan and customer.
 */
export async function validateAndApplyCoupon(code, planAmount, planId, customerId) {
  if (!code) return { isValid: false, discount: 0, finalAmount: planAmount, message: 'No coupon entered' };

  const coupon = await CouponModel.findOne({ code: code.toUpperCase().trim(), isActive: true });
  if (!coupon) {
    return { isValid: false, discount: 0, finalAmount: planAmount, message: 'Invalid or inactive coupon code' };
  }

  const now = new Date().toISOString();
  if (coupon.validFrom && now < coupon.validFrom) {
    return { isValid: false, discount: 0, finalAmount: planAmount, message: 'Coupon is not yet active' };
  }
  if (coupon.validUntil && now > coupon.validUntil) {
    return { isValid: false, discount: 0, finalAmount: planAmount, message: 'Coupon has expired' };
  }
  if (coupon.maxUses && coupon.currentUses >= coupon.maxUses) {
    return { isValid: false, discount: 0, finalAmount: planAmount, message: 'Coupon usage limit reached' };
  }
  if (coupon.applicablePlanIds && coupon.applicablePlanIds.length > 0 && !coupon.applicablePlanIds.includes(planId)) {
    return { isValid: false, discount: 0, finalAmount: planAmount, message: 'Coupon is not applicable to this plan' };
  }

  // Calculate discount
  let discount = 0;
  if (coupon.discountType === 'percentage') {
    discount = Math.round((planAmount * coupon.discountValue) / 100);
  } else {
    discount = Math.min(planAmount, coupon.discountValue);
  }

  const finalAmount = Math.max(0, planAmount - discount);
  return {
    isValid: true,
    coupon,
    discount,
    finalAmount,
    message: `Applied ${coupon.code}: ₹${discount} discount`,
  };
}

/**
 * Creates a Razorpay checkout order.
 */
export async function createCheckoutOrder({ customer, planId, billingInterval = 'monthly', couponCode = '' }) {
  const plan = await PlanModel.findById(planId);
  if (!plan) throw new Error('Selected plan does not exist');

  const basePrice = billingInterval === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
  const couponResult = await validateAndApplyCoupon(couponCode, basePrice, plan.id, customer.id);
  const payableAmount = couponResult.isValid ? couponResult.finalAmount : basePrice;

  const orderId = `order_${crypto.randomBytes(8).toString('hex')}`;
  const settings = await SettingsRepo.get();

  return {
    orderId,
    amount: payableAmount,
    currency: settings.currency || 'INR',
    planId: plan.id,
    planName: plan.name,
    billingInterval,
    discount: couponResult.discount || 0,
    couponCode: couponResult.isValid ? couponCode.toUpperCase() : null,
    razorpayKeyId: settings.razorpayKeyId || 'rzp_test_chickenstall',
  };
}

/**
 * Verifies Razorpay payment signature and activates the subscription.
 */
export async function verifyAndCompletePayment({
  customer,
  orderId,
  razorpayPaymentId,
  razorpaySignature,
  planId,
  billingInterval = 'monthly',
  amount,
  couponCode,
}) {
  // If razorpay secret is configured in production, verify HMAC
  if (process.env.NODE_ENV === 'production' && process.env.RAZORPAY_KEY_SECRET) {
    const text = `${orderId}|${razorpayPaymentId}`;
    const generated = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(text).digest('hex');
    if (generated !== razorpaySignature) {
      throw new Error('Invalid Razorpay payment signature verification failed');
    }
  }

  const receiptNumber = `REC-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const plan = await PlanModel.findById(planId);
  const planName = plan ? plan.name : 'Subscription Plan';

  // 1. Record Successful Payment
  const payment = await PaymentModel.insertOne({
    customerId: customer.id,
    customerEmail: customer.email,
    customerName: customer.name,
    subscriptionId: customer.subscriptionId || '',
    planId,
    planName,
    amount: parseFloat(amount) || 0,
    currency: 'INR',
    paymentMethod: 'razorpay',
    status: 'successful',
    razorpayOrderId: orderId,
    razorpayPaymentId,
    transactionReference: razorpayPaymentId || `TXN_${Date.now()}`,
    receiptNumber,
    recordedBy: 'system',
    createdAt: new Date().toISOString(),
  });

  // 2. Update Coupon Usage if used
  if (couponCode) {
    const coup = await CouponModel.findOne({ code: couponCode.toUpperCase() });
    if (coup) {
      await CouponModel.updateById(coup.id, {
        currentUses: (coup.currentUses || 0) + 1,
      });
    }
  }

  // 3. Activate or Upgrade Subscription
  if (customer.subscriptionId) {
    await changeSubscriptionPlan(customer.subscriptionId, planId, billingInterval, 'Razorpay Checkout');
  }

  return payment;
}

/**
 * Records a manual payment entered by an authorized Admin.
 */
export async function recordManualPayment({
  customerId,
  planId,
  billingInterval = 'monthly',
  amount,
  paymentMethod = 'cash',
  transactionReference = '',
  notes = '',
  adminUser,
}) {
  const customer = await CustomerModel.findById(customerId);
  if (!customer) throw new Error('Customer not found');

  const plan = await PlanModel.findById(planId);
  if (!plan) throw new Error('Plan not found');

  const receiptNumber = `MAN-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const payment = await PaymentModel.insertOne({
    customerId: customer.id,
    customerEmail: customer.email,
    customerName: customer.name,
    subscriptionId: customer.subscriptionId || '',
    planId: plan.id,
    planName: plan.name,
    amount: parseFloat(amount),
    currency: 'INR',
    paymentMethod,
    status: 'successful',
    transactionReference: transactionReference || `MANUAL_${Date.now()}`,
    receiptNumber,
    recordedBy: 'admin',
    recordedByAdminName: adminUser.name || adminUser.email,
    notes,
    createdAt: new Date().toISOString(),
  });

  // Activate / renew customer's subscription
  if (customer.subscriptionId) {
    await changeSubscriptionPlan(customer.subscriptionId, plan.id, billingInterval, adminUser);
  }

  // Audit Log
  await logAdminAction({
    adminId: adminUser.id,
    adminName: adminUser.name,
    adminEmail: adminUser.email,
    adminRole: adminUser.role,
    action: 'MANUAL_PAYMENT_RECORDED',
    targetType: 'payment',
    targetId: payment.id,
    targetLabel: `${customer.name} — ₹${amount} via ${paymentMethod}`,
    details: { receiptNumber, planId: plan.id, amount, paymentMethod, transactionReference, notes },
  });

  return payment;
}


/**
 * Customer submits a payment for admin review.
 * Does NOT activate subscription.
 */
export async function submitCustomerPayment({
  customer,
  planId,
  billingInterval = 'monthly',
  transactionReference,
  proofNote = '',
  paymentMethod = 'upi_manual',
}) {
  if (!transactionReference || transactionReference.trim().length < 3) {
    throw new Error('Transaction reference is required (minimum 3 characters)');
  }

  // Check for existing pending/submitted payment for this customer
  const existingPayments = await PaymentModel.find({ customerId: customer.id });
  const hasPending = existingPayments.some(p =>
    p.status === 'submitted' || p.status === 'under_review'
  );
  if (hasPending) {
    throw new Error('You already have a payment under review. Please wait for admin approval.');
  }

  const plan = await PlanModel.findById(planId);
  if (!plan) throw new Error('Selected plan does not exist');

  const basePrice = billingInterval === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
  const receiptNumber = `SUB-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const payment = await PaymentModel.insertOne({
    customerId: customer.id,
    customerEmail: customer.email,
    customerName: customer.name,
    subscriptionId: customer.subscriptionId || '',
    planId: plan.id,
    planName: plan.name,
    amount: basePrice,
    currency: 'INR',
    paymentMethod,
    status: 'submitted',
    transactionReference: transactionReference.trim(),
    receiptNumber,
    recordedBy: 'customer',
    proofNote: proofNote || null,
    createdAt: new Date().toISOString(),
  });

  // Update subscription status to payment_submitted
  if (customer.subscriptionId) {
    await SubscriptionModel.updateById(customer.subscriptionId, {
      status: 'payment_submitted',
      pendingPlanId: plan.id,
      pendingBillingInterval: billingInterval,
    });
  }

  return {
    success: true,
    paymentId: payment.id,
    receiptNumber: payment.receiptNumber,
    message: 'Payment submitted for admin review. You will be notified when approved.',
    status: 'submitted',
  };
}

/**
 * Admin approves a submitted payment and activates the subscription.
 */
export async function approvePayment(paymentId, adminId, adminName) {
  const payment = await PaymentModel.findById(paymentId);
  if (!payment) throw new Error('Payment not found');

  if (payment.status !== 'submitted' && payment.status !== 'under_review') {
    throw new Error(`Cannot approve payment with status: ${payment.status}`);
  }

  // Prevent customer from approving their own payment (paranoia check — backend enforces admin role)
  if (!adminId) throw new Error('Admin authentication required');

  const reviewedAt = new Date().toISOString();

  // Update payment to approved
  await PaymentModel.updateById(paymentId, {
    status: 'approved',
    reviewedByAdminId: adminId,
    reviewedByAdminName: adminName,
    reviewedAt,
  });

  // Activate subscription
  let subId = payment.subscriptionId;
  if (!subId) {
    const cust = await CustomerModel.findById(payment.customerId);
    subId = cust?.subscriptionId;
  }
  if (!subId) {
    const sub = await SubscriptionModel.findOne({ customerId: payment.customerId });
    subId = sub?.id;
  }

  if (subId) {
    const sub = await SubscriptionModel.findById(subId);
    if (sub) {
      const planId = sub.pendingPlanId || payment.planId;
      const billingInterval = sub.pendingBillingInterval || 'monthly';
      await changeSubscriptionPlan(subId, planId, billingInterval, { id: adminId, name: adminName, role: 'admin' });
    }
  }

  // Audit log
  await logAdminAction({
    adminId,
    adminName,
    adminRole: 'admin',
    action: 'PAYMENT_APPROVED',
    targetType: 'payment',
    targetId: paymentId,
    targetLabel: `${payment.customerName} — ₹${payment.amount} (${payment.planName})`,
    details: { paymentId, customerId: payment.customerId, planId: payment.planId, amount: payment.amount },
  });

  return { success: true, message: 'Payment approved and subscription activated.' };
}

/**
 * Admin rejects a submitted payment with a mandatory reason.
 */
export async function rejectPayment(paymentId, adminId, adminName, rejectionReason) {
  if (!rejectionReason || rejectionReason.trim().length < 5) {
    throw new Error('Rejection reason is required (minimum 5 characters)');
  }

  const payment = await PaymentModel.findById(paymentId);
  if (!payment) throw new Error('Payment not found');

  if (payment.status !== 'submitted' && payment.status !== 'under_review') {
    throw new Error(`Cannot reject payment with status: ${payment.status}`);
  }

  const reviewedAt = new Date().toISOString();

  await PaymentModel.updateById(paymentId, {
    status: 'rejected',
    rejectionReason: rejectionReason.trim(),
    reviewedByAdminId: adminId,
    reviewedByAdminName: adminName,
    reviewedAt,
  });

  // Reset subscription status to free tier / cancelled pending
  if (payment.subscriptionId) {
    await SubscriptionModel.updateById(payment.subscriptionId, {
      status: 'cancelled',
      pendingPlanId: null,
      pendingBillingInterval: null,
    });
  }

  await logAdminAction({
    adminId,
    adminName,
    adminRole: 'admin',
    action: 'PAYMENT_REJECTED',
    targetType: 'payment',
    targetId: paymentId,
    targetLabel: `${payment.customerName} — ₹${payment.amount} (${payment.planName})`,
    details: { paymentId, customerId: payment.customerId, rejectionReason },
  });

  return { success: true, message: 'Payment rejected.' };
}
