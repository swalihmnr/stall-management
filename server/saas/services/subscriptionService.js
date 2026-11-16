import {
  SubscriptionModel,
  CustomerModel,
  PlanModel,
  SettingsRepo,
} from '../db.js';
import { issueSignedEntitlement } from './entitlementService.js';
import { logAdminAction } from './auditService.js';

/**
 * Creates initial Free Trial subscription for a newly registered customer.
 */
export async function createTrialSubscription(customer) {
  const settings = await SettingsRepo.get();
  const trialDays = settings.defaultTrialDays || 14;
  const graceDays = settings.defaultGraceDays || 7;

  let trialPlan = await PlanModel.findOne({ slug: 'free-trial' });
  if (!trialPlan) {
    trialPlan = (await PlanModel.find({ isActive: true }))[0];
  }

  const now = new Date();
  const currentPeriodStart = now.toISOString();
  const currentPeriodEnd = new Date(now.getTime() + trialDays * 86400000).toISOString();
  const gracePeriodEnd = new Date(new Date(currentPeriodEnd).getTime() + graceDays * 86400000).toISOString();

  const subscription = await SubscriptionModel.insertOne({
    customerId: customer.id,
    customerEmail: customer.email,
    customerName: customer.name,
    planId: trialPlan ? trialPlan.id : 'plan_trial',
    planName: trialPlan ? trialPlan.name : 'Free Trial',
    status: 'trialing',
    billingInterval: 'free_trial',
    amount: 0,
    currency: settings.currency || 'INR',
    startDate: currentPeriodStart,
    currentPeriodStart,
    currentPeriodEnd,
    gracePeriodEnd,
    cancelledAt: null,
    cancelReason: null,
    autoRenew: false,
    latestPaymentId: null,
    history: [
      {
        action: 'TRIAL_STARTED',
        timestamp: currentPeriodStart,
        actor: 'system',
        note: `14-day free trial started on ${trialPlan ? trialPlan.name : 'Free Trial'}`,
        fromStatus: undefined,
        toStatus: 'trialing',
      },
    ],
  });

  // Link to customer
  await CustomerModel.updateById(customer.id, {
    currentPlanId: subscription.planId,
    currentPlanName: subscription.planName,
    subscriptionId: subscription.id,
    subscriptionStatus: subscription.status,
    subscriptionExpiry: subscription.currentPeriodEnd,
  });

  return subscription;
}

/**
 * Evaluates and updates dynamic subscription status based on current time.
 */
export async function evaluateSubscriptionStatus(sub) {
  if (!sub) return null;
  const now = Date.now();
  const periodEndTime = new Date(sub.currentPeriodEnd).getTime();
  const graceEndTime = new Date(sub.gracePeriodEnd).getTime();

  let targetStatus = sub.status;

  if (sub.status === 'suspended' || sub.status === 'cancelled') {
    return sub;
  }

  if (now > graceEndTime) {
    targetStatus = 'expired';
  } else if (now > periodEndTime) {
    targetStatus = 'past_due';
  }

  if (targetStatus !== sub.status) {
    await SubscriptionModel.updateById(sub.id, {
      status: targetStatus,
      history: [
        ...(sub.history || []),
        {
          action: `STATUS_TRANSITION_${targetStatus.toUpperCase()}`,
          timestamp: new Date().toISOString(),
          actor: 'system',
          note: `Auto status transition from ${sub.status} to ${targetStatus}`,
          fromStatus: sub.status,
          toStatus: targetStatus,
        },
      ],
    });
    sub.status = targetStatus;

    await CustomerModel.updateById(sub.customerId, {
      subscriptionStatus: targetStatus,
    });
  }

  return sub;
}

/**
 * Manually extends a customer's subscription expiry (Admin action).
 */
export async function manuallyExtendSubscription(subscriptionId, days, adminUser, reason = '') {
  const sub = await SubscriptionModel.findById(subscriptionId);
  if (!sub) throw new Error('Subscription not found');

  const settings = await SettingsRepo.get();
  const graceDays = settings.defaultGraceDays || 7;

  const currentEnd = new Date(sub.currentPeriodEnd);
  // If already expired in past, extend from now; otherwise extend from current period end
  const baseTime = currentEnd.getTime() > Date.now() ? currentEnd.getTime() : Date.now();
  const newPeriodEnd = new Date(baseTime + days * 86400000).toISOString();
  const newGraceEnd = new Date(new Date(newPeriodEnd).getTime() + graceDays * 86400000).toISOString();

  const prevStatus = sub.status;
  const newStatus = 'active';

  await SubscriptionModel.updateById(sub.id, {
    currentPeriodEnd: newPeriodEnd,
    gracePeriodEnd: newGraceEnd,
    status: newStatus,
    history: [
      ...(sub.history || []),
      {
        action: 'MANUAL_EXTENSION',
        timestamp: new Date().toISOString(),
        actor: adminUser.name || adminUser.email,
        note: `Extended by ${days} days until ${newPeriodEnd}. Reason: ${reason || 'Admin courtesy extension'}`,
        fromStatus: prevStatus,
        toStatus: newStatus,
      },
    ],
  });

  await CustomerModel.updateById(sub.customerId, {
    subscriptionStatus: newStatus,
    subscriptionExpiry: newPeriodEnd,
  });

  await logAdminAction({
    adminId: adminUser.id,
    adminName: adminUser.name,
    adminEmail: adminUser.email,
    adminRole: adminUser.role,
    action: 'SUBSCRIPTION_EXTENDED',
    targetType: 'subscription',
    targetId: sub.id,
    targetLabel: `${sub.customerName} (${sub.customerEmail})`,
    details: { daysExtended: days, newPeriodEnd, reason },
  });

  return await SubscriptionModel.findById(sub.id);
}

/**
 * Changes a customer's plan (Upgrade / Downgrade by Admin or Self-Checkout).
 */
export async function changeSubscriptionPlan(subscriptionId, newPlanId, billingInterval = 'monthly', actor = 'system') {
  const sub = await SubscriptionModel.findById(subscriptionId);
  if (!sub) throw new Error('Subscription not found');

  const newPlan = await PlanModel.findById(newPlanId);
  if (!newPlan) throw new Error('Target plan not found');

  const settings = await SettingsRepo.get();
  const graceDays = settings.defaultGraceDays || 7;

  const durationDays = billingInterval === 'yearly' ? 365 : 30;
  const amount = billingInterval === 'yearly' ? newPlan.yearlyPrice : newPlan.monthlyPrice;

  const now = new Date();
  const currentPeriodStart = now.toISOString();
  const currentPeriodEnd = new Date(now.getTime() + durationDays * 86400000).toISOString();
  const gracePeriodEnd = new Date(new Date(currentPeriodEnd).getTime() + graceDays * 86400000).toISOString();

  await SubscriptionModel.updateById(sub.id, {
    planId: newPlan.id,
    planName: newPlan.name,
    status: 'active',
    billingInterval,
    amount,
    currentPeriodStart,
    currentPeriodEnd,
    gracePeriodEnd,
    history: [
      ...(sub.history || []),
      {
        action: 'PLAN_CHANGED',
        timestamp: now.toISOString(),
        actor: typeof actor === 'object' ? actor.name : actor,
        note: `Plan changed to ${newPlan.name} (${billingInterval})`,
        fromStatus: sub.status,
        toStatus: 'active',
      },
    ],
  });

  await CustomerModel.updateById(sub.customerId, {
    currentPlanId: newPlan.id,
    currentPlanName: newPlan.name,
    subscriptionStatus: 'active',
    subscriptionExpiry: currentPeriodEnd,
  });

  return await SubscriptionModel.findById(sub.id);
}

/**
 * Cancels a subscription.
 */
export async function cancelSubscription(subscriptionId, reason = '', actor = 'customer') {
  const sub = await SubscriptionModel.findById(subscriptionId);
  if (!sub) throw new Error('Subscription not found');

  const now = new Date().toISOString();
  await SubscriptionModel.updateById(sub.id, {
    status: 'cancelled',
    cancelledAt: now,
    cancelReason: reason || 'Cancelled by user',
    autoRenew: false,
    history: [
      ...(sub.history || []),
      {
        action: 'SUBSCRIPTION_CANCELLED',
        timestamp: now,
        actor: typeof actor === 'object' ? actor.name : actor,
        note: `Cancelled. Reason: ${reason || 'None specified'}`,
        fromStatus: sub.status,
        toStatus: 'cancelled',
      },
    ],
  });

  await CustomerModel.updateById(sub.customerId, {
    subscriptionStatus: 'cancelled',
  });

  return await SubscriptionModel.findById(sub.id);
}

