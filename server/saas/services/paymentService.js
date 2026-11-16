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

