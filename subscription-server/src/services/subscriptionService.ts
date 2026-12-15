import { Types } from 'mongoose';
import {
  SubscriptionModel,
  PlanModel,
  PlatformSettingModel,
  ISubscription,
  SubscriptionStatus,
  BillingInterval,
} from '../models/index.js';
import { issueShopLicense } from './licenseService.js';
import { HttpError } from '../middleware/errorHandler.js';
import { cacheService } from './cacheService.js';

function assertOptimisticTimestamp(doc: ISubscription, expectedUpdatedAt?: string): void {
  if (!expectedUpdatedAt) return;
  const expectedMs = new Date(expectedUpdatedAt).getTime();
  if (!Number.isFinite(expectedMs)) return;
  const actualMs = doc.updatedAt?.getTime?.() || 0;
  if (actualMs !== expectedMs) {
    throw new HttpError(
      409,
      'Subscription was modified concurrently by another process or admin. Refresh and retry.',
      'CONCURRENT_MODIFICATION'
    );
  }
}

/**
 * Dynamically transitions active/trialing/past_due subscriptions based on current time.
 */
export async function evaluateSubscriptionLifecycle(sub: ISubscription): Promise<ISubscription> {
  if (
    sub.billingInterval === 'free' ||
    sub.status === 'suspended' ||
    sub.status === 'cancelled' ||
    sub.status === 'pending_payment' ||
    sub.status === 'payment_submitted' ||
    sub.status === 'under_review' ||
    sub.status === 'rejected'
  ) {
    return sub;
  }

  const now = Date.now();
  const periodEnd = sub.currentPeriodEnd.getTime();
  const graceEnd = sub.gracePeriodEnd.getTime();

  let nextStatus: SubscriptionStatus = sub.status;
  if (now > graceEnd) {
    nextStatus = 'expired';
  } else if (now > periodEnd) {
    nextStatus = 'past_due';
  }

  if (nextStatus !== sub.status) {
    const prev = sub.status;
    sub.status = nextStatus;
    sub.history.push({
      action: `AUTO_TRANSITION_${nextStatus.toUpperCase()}`,
      timestamp: new Date(),
      actor: 'system',
      note: `Automatic transition from ${prev} to ${nextStatus}`,
      fromStatus: prev,
      toStatus: nextStatus,
    });
    await sub.save();

    const plan = await PlanModel.findById(sub.planId);
    if (plan) {
      await issueShopLicense({
        userId: sub.userId,
        shopId: sub.shopId,
        subscription: sub,
        plan,
        preserveRevoked: true,
      });
    }
    await cacheService.invalidateSubscriptionCache(sub._id.toString(), sub.userId.toString());
  }

  return sub;
}

/**
 * Activates or changes a shop's subscription plan (used strictly after verified payment or authorized admin action).
 */
export async function activateSubscriptionPlan(params: {
  subscriptionId: Types.ObjectId | string;
  planId: Types.ObjectId | string;
  billingInterval: BillingInterval;
  actor: string;
  paymentId?: Types.ObjectId | null;
  note?: string;
}) {
  const sub = await SubscriptionModel.findById(params.subscriptionId);
  if (!sub) throw new HttpError(404, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND');

  const plan = await PlanModel.findById(params.planId);
  if (!plan) throw new HttpError(404, 'Plan not found', 'PLAN_NOT_FOUND');

  const settings = await PlatformSettingModel.findOne({ singletonKey: 'default' });
  const graceDays = settings?.defaultGraceDays ?? 7;

  const now = new Date();
  let periodEnd: Date;
  let amount = 0;

  if (plan.slug === 'free' || params.billingInterval === 'free') {
    periodEnd = new Date(now.getTime() + 36500 * 86400 * 1000);
    amount = 0;
  } else {
    const durationDays = params.billingInterval === 'yearly' ? 365 : 30;
    periodEnd = new Date(now.getTime() + durationDays * 86400 * 1000);
    amount = params.billingInterval === 'yearly' ? plan.pricing.yearly : plan.pricing.monthly;
  }

  const graceEnd = new Date(periodEnd.getTime() + graceDays * 86400 * 1000);
  const prevStatus = sub.status;

  sub.planId = plan._id;
  sub.planSlug = plan.slug;
  sub.planName = plan.name;
  sub.pendingPlanId = null;
  sub.pendingBillingInterval = null;
  sub.billingInterval = plan.slug === 'free' ? 'free' : params.billingInterval;
  sub.status = 'active';
  sub.amount = amount;
  sub.currency = plan.pricing.currency || 'INR';
  sub.currentPeriodStart = now;
  sub.currentPeriodEnd = periodEnd;
  sub.gracePeriodEnd = graceEnd;
  sub.rejectionReason = null;
  if (params.paymentId) sub.latestPaymentId = params.paymentId;

  sub.history.push({
    action: 'PLAN_ACTIVATED',
    timestamp: now,
    actor: params.actor,
    note: params.note || `Activated ${plan.name} (${sub.billingInterval})`,
    fromStatus: prevStatus,
    toStatus: 'active',
  });

  await sub.save();

  const { license, entitlement } = await issueShopLicense({
    userId: sub.userId,
    shopId: sub.shopId,
    subscription: sub,
    plan,
    preserveRevoked: false,
  });

  await cacheService.invalidateSubscriptionCache(sub._id.toString(), sub.userId.toString());

  return { subscription: sub, license, entitlement };
}

export async function extendSubscriptionExpiry(
  subscriptionId: string,
  additionalDays: number,
  actor: string,
  reason: string,
  expectedUpdatedAt?: string
) {
  const sub = await SubscriptionModel.findById(subscriptionId);
  if (!sub) throw new HttpError(404, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND');
  assertOptimisticTimestamp(sub, expectedUpdatedAt);

  const settings = await PlatformSettingModel.findOne({ singletonKey: 'default' });
  const graceDays = settings?.defaultGraceDays ?? 7;

  const baseTime = Math.max(Date.now(), sub.currentPeriodEnd.getTime());
  const newEnd = new Date(baseTime + additionalDays * 86400 * 1000);
  const newGrace = new Date(newEnd.getTime() + graceDays * 86400 * 1000);
  const prevStatus = sub.status;

  sub.currentPeriodEnd = newEnd;
  sub.gracePeriodEnd = newGrace;
  sub.status = 'active';
  sub.history.push({
    action: 'EXPIRY_EXTENDED',
    timestamp: new Date(),
    actor,
    note: `Extended +${additionalDays} days. Reason: ${reason}`,
    fromStatus: prevStatus,
    toStatus: 'active',
  });
  await sub.save();

  const plan = await PlanModel.findById(sub.planId);
  const issued = plan
    ? await issueShopLicense({
        userId: sub.userId,
        shopId: sub.shopId,
        subscription: sub,
        plan,
        preserveRevoked: false,
      })
    : null;

  await cacheService.invalidateSubscriptionCache(sub._id.toString(), sub.userId.toString());

  return { subscription: sub, license: issued?.license || null };
}

export async function setSubscriptionSuspension(
  subscriptionId: string,
  suspend: boolean,
  actor: string,
  reason: string,
  expectedUpdatedAt?: string
) {
  const sub = await SubscriptionModel.findById(subscriptionId);
  if (!sub) throw new HttpError(404, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND');
  assertOptimisticTimestamp(sub, expectedUpdatedAt);

  const prev = sub.status;
  const target: SubscriptionStatus = suspend ? 'suspended' : 'active';
  sub.status = target;
  sub.history.push({
    action: suspend ? 'SUBSCRIPTION_SUSPENDED' : 'SUBSCRIPTION_REACTIVATED',
    timestamp: new Date(),
    actor,
    note: reason,
    fromStatus: prev,
    toStatus: target,
  });
  await sub.save();

  const plan = await PlanModel.findById(sub.planId);
  if (plan) {
    await issueShopLicense({
      userId: sub.userId,
      shopId: sub.shopId,
      subscription: sub,
      plan,
      preserveRevoked: true,
    });
  }
  await cacheService.invalidateSubscriptionCache(sub._id.toString(), sub.userId.toString());
  return sub;
}

export async function cancelShopSubscription(
  subscriptionId: string,
  actor: string,
  reason: string,
  expectedUpdatedAt?: string
) {
  const sub = await SubscriptionModel.findById(subscriptionId);
  if (!sub) throw new HttpError(404, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND');
  assertOptimisticTimestamp(sub, expectedUpdatedAt);

  const prev = sub.status;
  sub.status = 'cancelled';
  sub.cancelledAt = new Date();
  sub.cancelReason = reason || 'Cancelled by owner';
  sub.autoRenew = false;
  sub.history.push({
    action: 'SUBSCRIPTION_CANCELLED',
    timestamp: new Date(),
    actor,
    note: sub.cancelReason,
    fromStatus: prev,
    toStatus: 'cancelled',
  });
  await sub.save();

  const plan = await PlanModel.findById(sub.planId);
  if (plan) {
    await issueShopLicense({
      userId: sub.userId,
      shopId: sub.shopId,
      subscription: sub,
      plan,
      preserveRevoked: true,
    });
  }
  await cacheService.invalidateSubscriptionCache(sub._id.toString(), sub.userId.toString());
  return sub;
}

