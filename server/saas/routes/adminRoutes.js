import express from 'express';
import bcrypt from 'bcryptjs';
import {
  AdminUserModel,
  CustomerModel,
  PlanModel,
  SubscriptionModel,
  PaymentModel,
  CouponModel,
  AuditLogModel,
  SettingsRepo,
} from '../db.js';
import { loginAdmin } from '../services/authService.js';
import {
  evaluateSubscriptionStatus,
  manuallyExtendSubscription,
  changeSubscriptionPlan,
  cancelSubscription,
} from '../services/subscriptionService.js';
import { recordManualPayment, approvePayment, rejectPayment } from '../services/paymentService.js';
import { logAdminAction } from '../services/auditService.js';
import { adminAuthMiddleware } from '../middleware/adminAuth.js';
import { requireRole } from '../middleware/rbac.js';

const router = express.Router();

// ── Auth Endpoints ───────────────────────────────────────────────────────────

router.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    const ipAddress = req.ip || req.connection.remoteAddress || '';
    const result = await loginAdmin(email, password, ipAddress);
    res.json({
      success: true,
      token: result.token,
      admin: {
        id: result.admin.id,
        name: result.admin.name,
        email: result.admin.email,
        role: result.admin.role,
        permissions: result.admin.permissions,
      },
    });
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
});

router.get('/auth/me', adminAuthMiddleware, (req, res) => {
  res.json({
    admin: {
      id: req.admin.id,
      name: req.admin.name,
      email: req.admin.email,
      role: req.admin.role,
      permissions: req.admin.permissions,
    },
  });
});

// ── 1. Overview Dashboard Analytics ──────────────────────────────────────────

router.get(['/dashboard', '/overview'], adminAuthMiddleware, async (req, res) => {
  try {
    const customers = await CustomerModel.find();
    const rawSubs = await SubscriptionModel.find();
    const payments = await PaymentModel.find();
    const plans = await PlanModel.find();

    // Evaluate statuses dynamically
    const subscriptions = await Promise.all(rawSubs.map(evaluateSubscriptionStatus));

    const totalCustomers = customers.length;
    const activeSubs = subscriptions.filter((s) => s.status === 'active').length;
    const trialSubs = subscriptions.filter((s) => s.status === 'trialing').length;
    const pastDueSubs = subscriptions.filter((s) => s.status === 'past_due').length;
    const expiredSubs = subscriptions.filter((s) => s.status === 'expired').length;
    const cancelledSubs = subscriptions.filter((s) => s.status === 'cancelled').length;

    // Financial Metrics
    let mrr = 0;
    subscriptions.forEach((s) => {
      if (s.status === 'active') {
        if (s.billingInterval === 'yearly') {
          mrr += Math.round((s.amount || 0) / 12);
        } else if (s.billingInterval === 'monthly') {
          mrr += s.amount || 0;
        }
      }
    });
    const arr = mrr * 12;

    const successfulPayments = payments.filter((p) => p.status === 'successful');
    const failedPayments = payments.filter((p) => p.status === 'failed');
    const totalRevenue = successfulPayments.reduce((acc, p) => acc + (p.amount || 0), 0);

    // Conversion rate: customers with active paid subscription / total customers
    const paidCustomersCount = subscriptions.filter(
      (s) => s.status === 'active' && s.billingInterval !== 'free_trial'
    ).length;
    const conversionRate = totalCustomers > 0 ? ((paidCustomersCount / totalCustomers) * 100).toFixed(1) : 0;

    // Upcoming Expirations (Next 7 days)
    const now = Date.now();
    const in7Days = now + 7 * 86400000;
    const upcomingExpirations = subscriptions
      .filter((s) => {
        const end = new Date(s.currentPeriodEnd).getTime();
        return (s.status === 'active' || s.status === 'trialing') && end >= now && end <= in7Days;
      })
      .slice(0, 10);

    // Recent 5 customers & recent 5 payments
    const recentCustomers = customers.slice(-5).reverse();
    const recentPayments = payments.slice(-5).reverse();

    res.json({
      overview: {
        totalCustomers,
        activeSubscriptions: activeSubs,
        mrr,
        arr,
        totalRevenue,
      },
      metrics: {
        totalCustomers,
        activeSubs,
        trialSubs,
        pastDueSubs,
        expiredSubs,
        cancelledSubs,
        mrr,
        arr,
        totalRevenue,
        failedPaymentsCount: failedPayments.length,
        conversionRate: `${conversionRate}%`,
        totalPlansCount: plans.length,
      },
      upcomingExpirations,
      recentCustomers,
      recentPayments,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── 2. Customer Management ───────────────────────────────────────────────────

router.get('/customers', adminAuthMiddleware, async (req, res) => {
  try {
    const { search = '', status = '', plan = '' } = req.query;
    let customers = await CustomerModel.find();

    if (search) {
      const q = String(search).toLowerCase();
      customers = customers.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          (c.phone && c.phone.includes(q)) ||
          (c.businessName && c.businessName.toLowerCase().includes(q)) ||
          c.id.includes(q)
      );
    }

    if (status) {
      customers = customers.filter((c) => c.status === status);
    }

    if (plan) {
      customers = customers.filter((c) => c.currentPlanId === plan);
    }

    res.json({ customers: customers.slice(-100).reverse() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/customers/:id', adminAuthMiddleware, async (req, res) => {
  try {
    const customer = await CustomerModel.findById(req.params.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const subscription = customer.subscriptionId
      ? await SubscriptionModel.findById(customer.subscriptionId)
      : null;
    const payments = await PaymentModel.find({ customerId: customer.id });

    res.json({
      customer,
      subscription,
      payments: payments.reverse(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/customers/:id/status', adminAuthMiddleware, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const { status } = req.body;
    if (!['active', 'suspended', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const updated = await CustomerModel.updateById(req.params.id, { status });
    if (!updated) return res.status(404).json({ error: 'Customer not found' });

    // If suspended, also suspend active subscription
    if (status === 'suspended' && updated.subscriptionId) {
      await SubscriptionModel.updateById(updated.subscriptionId, { status: 'suspended' });
    } else if (status === 'active' && updated.subscriptionId) {
      await SubscriptionModel.updateById(updated.subscriptionId, { status: 'active' });
    }

    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: status === 'suspended' ? 'CUSTOMER_SUSPENDED' : 'CUSTOMER_ACTIVATED',
      targetType: 'customer',
      targetId: updated.id,
      targetLabel: `${updated.name} (${updated.email})`,
      details: { newStatus: status },
      ipAddress: req.ip,
    });

    res.json({ success: true, customer: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/customers/:id/notes', adminAuthMiddleware, async (req, res) => {
  try {
    const { adminNotes } = req.body;
    const updated = await CustomerModel.updateById(req.params.id, { adminNotes: String(adminNotes || '') });
    if (!updated) return res.status(404).json({ error: 'Customer not found' });

    res.json({ success: true, customer: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── 3. Subscription Management ───────────────────────────────────────────────

router.get('/subscriptions', adminAuthMiddleware, async (req, res) => {
  try {
    const { status = '' } = req.query;
    let subs = await SubscriptionModel.find();
    subs = await Promise.all(subs.map(evaluateSubscriptionStatus));

    if (status) {
      subs = subs.filter((s) => s.status === status);
    }

    res.json({ subscriptions: subs.slice(-100).reverse() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/subscriptions/:id', adminAuthMiddleware, async (req, res) => {
  try {
    const sub = await SubscriptionModel.findById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Subscription not found' });
    const evaluated = await evaluateSubscriptionStatus(sub);
    res.json({ success: true, subscription: evaluated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/subscriptions/:id/extend', adminAuthMiddleware, requireRole(['super_admin', 'admin', 'support_staff']), async (req, res) => {
  try {
    const { days = 14, reason = '' } = req.body;
    const numDays = parseInt(days, 10);
    if (isNaN(numDays) || numDays <= 0 || numDays > 365) {
      return res.status(400).json({ error: 'Days must be a positive number up to 365' });
    }

    const updated = await manuallyExtendSubscription(req.params.id, numDays, req.admin, reason);
    res.json({ success: true, subscription: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/subscriptions/:id/change-plan', adminAuthMiddleware, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const { planId, billingInterval = 'monthly' } = req.body;
    const updated = await changeSubscriptionPlan(req.params.id, planId, billingInterval, req.admin);

    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: 'SUBSCRIPTION_PLAN_CHANGED',
      targetType: 'subscription',
      targetId: updated.id,
      targetLabel: `${updated.customerName} → ${updated.planName}`,
      details: { newPlanId: planId, billingInterval },
      ipAddress: req.ip,
    });

    res.json({ success: true, subscription: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/subscriptions/:id/cancel', adminAuthMiddleware, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const { reason = '' } = req.body;
    const updated = await cancelSubscription(req.params.id, reason, req.admin);

    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: 'SUBSCRIPTION_CANCELLED_BY_ADMIN',
      targetType: 'subscription',
      targetId: updated.id,
      targetLabel: updated.customerName,
      details: { reason },
      ipAddress: req.ip,
    });

    res.json({ success: true, subscription: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── 4. Subscription Plan Management ──────────────────────────────────────────

router.get('/plans', adminAuthMiddleware, async (req, res) => {
  try {
    const plans = await PlanModel.find();
    res.json({ plans: plans.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0)) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/plans', adminAuthMiddleware, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const {
      name,
      slug,
      description = '',
      monthlyPrice = 0,
      yearlyPrice = 0,
      trialDays = 0,
      billingInterval = 'monthly',
      maxDevices = 1,
      features = [],
      entitlements = {},
      displayOrder = 1,
      isActive = true,
    } = req.body;

    if (!name || !slug) {
      return res.status(400).json({ error: 'Plan name and unique slug are required' });
    }

    const plan = await PlanModel.insertOne({
      id: `plan_${slug.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`,
      name: name.trim(),
      slug: slug.toLowerCase().trim(),
      description,
      monthlyPrice: parseFloat(monthlyPrice) || 0,
      yearlyPrice: parseFloat(yearlyPrice) || 0,
      trialDays: parseInt(trialDays, 10) || 0,
      billingInterval,
      maxDevices: parseInt(maxDevices, 10) || 1,
      features: Array.isArray(features) ? features : [],
      entitlements: typeof entitlements === 'object' ? entitlements : {},
      displayOrder: parseInt(displayOrder, 10) || 1,
      isActive: Boolean(isActive),
      isArchived: false,
    });

    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: 'PLAN_CREATED',
      targetType: 'plan',
      targetId: plan.id,
      targetLabel: plan.name,
      details: { monthlyPrice, yearlyPrice, features },
      ipAddress: req.ip,
    });

    res.json({ success: true, plan });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/plans/:id', adminAuthMiddleware, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const updated = await PlanModel.updateById(req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Plan not found' });

    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: 'PLAN_MODIFIED',
      targetType: 'plan',
      targetId: updated.id,
      targetLabel: updated.name,
      details: req.body,
      ipAddress: req.ip,
    });

    res.json({ success: true, plan: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/plans/:id', adminAuthMiddleware, requireRole(['super_admin']), async (req, res) => {
  try {
    const updated = await PlanModel.updateById(req.params.id, { isActive: false, isArchived: true });
    if (!updated) return res.status(404).json({ error: 'Plan not found' });

    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: 'PLAN_ARCHIVED',
      targetType: 'plan',
      targetId: updated.id,
      targetLabel: updated.name,
      ipAddress: req.ip,
    });

    res.json({ success: true, message: 'Plan archived successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── 5. Payment Management ────────────────────────────────────────────────────

router.get('/payments', adminAuthMiddleware, async (req, res) => {
  try {
    const { status = '', search = '' } = req.query;
    let payments = await PaymentModel.find();

    if (status) payments = payments.filter((p) => p.status === status);
    if (search) {
      const q = String(search).toLowerCase();
      payments = payments.filter(
        (p) =>
          p.customerName.toLowerCase().includes(q) ||
          p.customerEmail.toLowerCase().includes(q) ||
          (p.receiptNumber && p.receiptNumber.toLowerCase().includes(q)) ||
          (p.transactionReference && p.transactionReference.toLowerCase().includes(q))
      );
    }

    res.json({ payments: payments.slice(-100).reverse() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/payments/manual', adminAuthMiddleware, requireRole(['super_admin', 'finance_manager', 'admin']), async (req, res) => {
  try {
    const {
      customerId,
      planId,
      billingInterval = 'monthly',
      amount,
      paymentMethod = 'cash',
      transactionReference = '',
      notes = '',
    } = req.body;

    if (!customerId || !planId || !amount) {
      return res.status(400).json({ error: 'Customer, Plan, and Amount are required' });
    }

    const payment = await recordManualPayment({
      customerId,
      planId,
      billingInterval,
      amount: parseFloat(amount),
      paymentMethod,
      transactionReference,
      notes,
      adminUser: req.admin,
    });

    res.json({ success: true, payment });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── 6. Coupon Management ─────────────────────────────────────────────────────

router.get('/coupons', adminAuthMiddleware, async (req, res) => {
  try {
    const coupons = await CouponModel.find();
    res.json({ coupons: coupons.reverse() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/coupons', adminAuthMiddleware, requireRole(['super_admin', 'admin', 'finance_manager']), async (req, res) => {
  try {
    const {
      code,
      discountType = 'percentage',
      discountValue,
      validFrom,
      validUntil,
      maxUses = 500,
      perCustomerLimit = 1,
      applicablePlanIds = [],
    } = req.body;

    if (!code || !discountValue) {
      return res.status(400).json({ error: 'Coupon code and discount value are required' });
    }

    const coupon = await CouponModel.insertOne({
      id: `coup_${code.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      code: code.toUpperCase().trim(),
      discountType,
      discountValue: parseFloat(discountValue),
      validFrom: validFrom || new Date().toISOString(),
      validUntil: validUntil || '2030-12-31T23:59:59.000Z',
      maxUses: parseInt(maxUses, 10) || 500,
      currentUses: 0,
      perCustomerLimit: parseInt(perCustomerLimit, 10) || 1,
      applicablePlanIds: Array.isArray(applicablePlanIds) ? applicablePlanIds : [],
      isActive: true,
    });

    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: 'COUPON_CREATED',
      targetType: 'coupon',
      targetId: coupon.id,
      targetLabel: coupon.code,
      details: { discountType, discountValue },
      ipAddress: req.ip,
    });

    res.json({ success: true, coupon });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/coupons/:id', adminAuthMiddleware, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const updated = await CouponModel.updateById(req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Coupon not found' });

    res.json({ success: true, coupon: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── 7. Admin User & Role Management ──────────────────────────────────────────

router.get('/admins', adminAuthMiddleware, requireRole(['super_admin']), async (req, res) => {
  try {
    const admins = await AdminUserModel.find();
    const sanitized = admins.map(({ passwordHash, ...safe }) => safe);
    res.json({ admins: sanitized });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/admins', adminAuthMiddleware, requireRole(['super_admin']), async (req, res) => {
  try {
    const { name, email, password, role = 'support_staff' } = req.body;
    if (!email || !password || !name) {
      return res.status(400).json({ error: 'Name, email, and password are required' });
    }

    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync(password, salt);

    const newAdmin = await AdminUserModel.insertOne({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      passwordHash,
      role,
      permissions: role === 'super_admin' ? ['*'] : [role],
      status: 'active',
      lastLoginAt: null,
    });

    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: 'ADMIN_USER_CREATED',
      targetType: 'admin',
      targetId: newAdmin.id,
      targetLabel: `${newAdmin.name} (${newAdmin.email})`,
      details: { role },
      ipAddress: req.ip,
    });

    const { passwordHash: _, ...safe } = newAdmin;
    res.json({ success: true, admin: safe });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── 8. Audit Logs ────────────────────────────────────────────────────────────

router.get('/audit-logs', adminAuthMiddleware, async (req, res) => {
  try {
    const { action = '', targetType = '' } = req.query;
    let logs = await AuditLogModel.find();

    if (action) logs = logs.filter((l) => l.action === action);
    if (targetType) logs = logs.filter((l) => l.targetType === targetType);

    res.json({ logs: logs.slice(-150).reverse() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── 9. SaaS Platform Settings ────────────────────────────────────────────────

router.get('/settings', adminAuthMiddleware, async (req, res) => {
  try {
    const settings = await SettingsRepo.get();
    res.json({ settings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/settings', adminAuthMiddleware, requireRole(['super_admin']), async (req, res) => {
  try {
    const updated = await SettingsRepo.update(req.body);
    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: 'SETTINGS_UPDATED',
      targetType: 'setting',
      targetId: 'saas_settings',
      details: req.body,
      ipAddress: req.ip,
    });

    res.json({ success: true, settings: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── 10. Database Health & Storage Monitoring (Neon PostgreSQL) ───────────────

import { getStorageMetrics, pruneOldAuditLogs } from '../services/storageService.js';
import { benchmarkCompression } from '../postgres/compression.js';
import { testConnection } from '../postgres/pool.js';

router.get('/system/storage-stats', adminAuthMiddleware, async (req, res) => {
  try {
    const stats = await getStorageMetrics();
    res.json({ success: true, stats });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/system/db-health', adminAuthMiddleware, async (req, res) => {
  try {
    const health = await testConnection();
    res.json({ success: true, health });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/system/prune-audit', adminAuthMiddleware, requireRole(['super_admin']), async (req, res) => {
  try {
    const retentionDays = parseInt(req.body.retentionDays || 180, 10);
    const result = await pruneOldAuditLogs(retentionDays);
    await logAdminAction({
      adminId: req.admin.id,
      adminName: req.admin.name,
      adminEmail: req.admin.email,
      adminRole: req.admin.role,
      action: 'AUDIT_LOGS_PRUNED',
      targetType: 'system',
      targetId: 'audit_logs',
      details: result,
      ipAddress: req.ip,
    });
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/system/compression-benchmark', adminAuthMiddleware, async (req, res) => {
  try {
    const sample = req.body.payload || {
      sampleRecord: 'Large JSON audit payload simulation with extensive historical diffs and device diagnostics',
      timestamp: new Date().toISOString(),
      metadata: Array.from({ length: 50 }, (_, i) => ({
        index: i,
        key: `meta_key_${i}`,
        value: `Arbitrary verbose text value describing state change for index ${i} with extra padding data`,
      })),
    };
    const benchmark = benchmarkCompression(sample);
    res.json({ success: true, benchmark });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Admin Payment Approval ───────────────────────────────────────────────────

router.get('/payments/pending', adminAuthMiddleware, async (req, res) => {
  try {
    const allPayments = await PaymentModel.find();
    const pending = allPayments.filter(p => p.status === 'submitted' || p.status === 'under_review');
    // Enrich with customer info
    const enriched = await Promise.all(pending.map(async (p) => {
      const customer = await CustomerModel.findById(p.customerId);
      const plan = await PlanModel.findById(p.planId);
      return {
        ...p,
        customerEmail: customer?.email,
        customerPhone: customer?.phone,
        isEmailVerified: customer?.isEmailVerified,
        planName: plan?.name,
        planMonthlyPrice: plan?.monthlyPrice,
      };
    }));
    res.json({ success: true, payments: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/payments/:id/approve', adminAuthMiddleware, async (req, res) => {
  try {
    const result = await approvePayment(req.params.id, req.admin.id, req.admin.name);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/payments/:id/reject', adminAuthMiddleware, async (req, res) => {
  try {
    const { rejectionReason } = req.body;
    if (!rejectionReason) {
      return res.status(400).json({ error: 'rejectionReason is required' });
    }
    const result = await rejectPayment(req.params.id, req.admin.id, req.admin.name, rejectionReason);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

