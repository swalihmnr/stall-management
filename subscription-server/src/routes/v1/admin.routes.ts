import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticateJwt, AuthenticatedRequest } from '../../middleware/auth.js';
import { requireAnyAdmin, requireRoles } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { getDatabaseHealth } from '../../config/database.js';
import {
  UserModel,
  ShopModel,
  SubscriptionModel,
  PaymentModel,
  LicenseModel,
  DeviceModel,
  CouponModel,
  AuditLogModel,
  PlatformSettingModel,
} from '../../models/index.js';
import {
  evaluateSubscriptionLifecycle,
  activateSubscriptionPlan,
  extendSubscriptionExpiry,
  setSubscriptionSuspension,
  cancelShopSubscription,
} from '../../services/subscriptionService.js';
import {
  approveSubmittedPayment,
  rejectSubmittedPayment,
  recordAdminManualPayment,
} from '../../services/paymentService.js';
import { revokeLicense, reinstateLicense } from '../../services/licenseService.js';
import { deactivateDevice } from '../../services/deviceService.js';
import { logAuditEvent } from '../../services/auditService.js';
import { listAllPlansAdmin } from '../../services/planService.js';
import { revokeAllUserSessions } from '../../services/authService.js';
import { cacheService } from '../../services/cacheService.js';
import { HttpError } from '../../middleware/errorHandler.js';

const router = Router();
router.use(authenticateJwt, requireAnyAdmin);

function parsePagination(query: Record<string, unknown>) {
  const page = Math.max(1, parseInt(String(query.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(query.limit || '50'), 10) || 50));
  return { page, limit, skip: (page - 1) * limit };
}

router.get('/dashboard', async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const [customers, shops, subsRaw, payments, licenses, devices, plans] = await Promise.all([
      UserModel.find({ role: 'customer' }),
      ShopModel.find(),
      SubscriptionModel.find(),
      PaymentModel.find().sort({ createdAt: -1 }),
      LicenseModel.find(),
      DeviceModel.find({ status: 'active' }),
      listAllPlansAdmin(),
    ]);

    const subscriptions = await Promise.all(subsRaw.map(evaluateSubscriptionLifecycle));
    const activeSubs = subscriptions.filter((s) => s.status === 'active').length;
    const trialSubs = subscriptions.filter((s) => s.status === 'trialing').length;
    const pastDueSubs = subscriptions.filter((s) => s.status === 'past_due').length;
    const expiredSubs = subscriptions.filter((s) => s.status === 'expired').length;
    const cancelledSubs = subscriptions.filter((s) => s.status === 'cancelled').length;

    const mrr = subscriptions
      .filter((s) => s.status === 'active' && s.amount > 0)
      .reduce((acc, s) => acc + (s.billingInterval === 'yearly' ? Math.round(s.amount / 12) : s.amount), 0);
    const arr = mrr * 12;

    const totalRevenue = payments
      .filter((p) => p.status === 'successful' || p.status === 'approved')
      .reduce((sum, p) => sum + p.amount, 0);

    const pendingApprovalsCount = payments.filter(
      (p) => p.status === 'submitted' || p.status === 'under_review'
    ).length;

    res.json({
      metrics: {
        totalCustomers: customers.length,
        totalShops: shops.length,
        activeSubs,
        trialSubs,
        pastDueSubs,
        expiredSubs,
        cancelledSubs,
        mrr,
        arr,
        totalRevenue,
        pendingApprovalsCount,
        activeLicenses: licenses.filter((l) => l.status === 'active').length,
        activeDevices: devices.length,
        totalPlansCount: plans.length,
      },
      recentCustomers: customers.slice(-5).reverse().map((c) => ({
        id: c._id,
        name: c.name,
        email: c.email,
        accountStatus: c.accountStatus,
        verificationStatus: c.verificationStatus,
        createdAt: c.createdAt,
      })),
      recentPayments: payments.slice(0, 8),
      database: getDatabaseHealth(),
    });
  } catch (err) {
    next(err);
  }
});

// ── Customers ────────────────────────────────────────────────────────────────
router.get('/customers', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePagination(req.query as any);
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();

    const filter: Record<string, unknown> = { role: 'customer' };
    if (status) filter.accountStatus = status;
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
      ];
    }

    const [customers, total] = await Promise.all([
      UserModel.find(filter).select('-passwordHash').sort({ createdAt: -1 }).skip(skip).limit(limit),
      UserModel.countDocuments(filter),
    ]);

    res.json({ customers, pagination: { page, limit, total } });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/customers/:userId/status',
  requireRoles(['super_admin', 'admin']),
  validateBody(z.object({ accountStatus: z.enum(['active', 'suspended']) })),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = await UserModel.findById(req.params.userId).select('-passwordHash');
      if (!user) throw new HttpError(404, 'Customer not found', 'USER_NOT_FOUND');

      user.accountStatus = req.body.accountStatus;
      await user.save();

      if (req.body.accountStatus === 'suspended') {
        await Promise.all([
          revokeAllUserSessions(user._id.toString()),
          LicenseModel.updateMany(
            { userId: user._id, status: { $ne: 'revoked' } },
            { $set: { status: 'suspended' } }
          ),
        ]);
      } else if (req.body.accountStatus === 'active') {
        const activeSubs = await SubscriptionModel.find({ userId: user._id, status: 'active' }).select('shopId');
        for (const sub of activeSubs) {
          await LicenseModel.updateMany(
            { shopId: sub.shopId, status: 'suspended' },
            { $set: { status: 'active' } }
          );
        }
      }
      await cacheService.invalidateUserCache(user._id.toString());

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: `CUSTOMER_${req.body.accountStatus.toUpperCase()}`,
        targetType: 'user',
        targetId: user._id.toString(),
        targetLabel: user.email,
        ipAddress: req.ip || '',
      });

      res.json({ success: true, customer: user });
    } catch (err) {
      next(err);
    }
  }
);

// ── Shops ────────────────────────────────────────────────────────────────────
router.get('/shops', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePagination(req.query as any);
    const search = String(req.query.search || '').trim();
    const filter: Record<string, unknown> = {};
    if (search) filter.name = { $regex: search, $options: 'i' };

    const [shops, total] = await Promise.all([
      ShopModel.find(filter)
        .populate('ownerId', 'name email phone verificationStatus accountStatus')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ShopModel.countDocuments(filter),
    ]);

    const enriched = await Promise.all(
      shops.map(async (shop) => {
        const [subscription, license, activeDeviceCount] = await Promise.all([
          SubscriptionModel.findOne({ shopId: shop._id }),
          LicenseModel.findOne({ shopId: shop._id }).select('-lastSignedToken'),
          DeviceModel.countDocuments({ shopId: shop._id, status: 'active' }),
        ]);
        return { shop, subscription, license, activeDeviceCount };
      })
    );

    res.json({ shops: enriched, pagination: { page, limit, total } });
  } catch (err) {
    next(err);
  }
});

// ── Plans (read for all admins; write reserved in superAdmin.routes.ts or super_admin/admin)
router.get('/plans', async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const plans = await listAllPlansAdmin();
    res.json({ plans });
  } catch (err) {
    next(err);
  }
});

// ── Subscriptions ────────────────────────────────────────────────────────────
router.get('/subscriptions', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePagination(req.query as any);
    const status = String(req.query.status || '').trim();
    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;

    const [subsRaw, total] = await Promise.all([
      SubscriptionModel.find(filter)
        .populate('userId', 'name email')
        .populate('shopId', 'name status')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit),
      SubscriptionModel.countDocuments(filter),
    ]);
    const subscriptions = await Promise.all(subsRaw.map(evaluateSubscriptionLifecycle));
    res.json({ subscriptions, pagination: { page, limit, total } });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/subscriptions/:id/extend',
  requireRoles(['super_admin', 'admin', 'support_staff']),
  validateBody(z.object({ days: z.number().int().min(1).max(365), reason: z.string().trim().min(3) })),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await extendSubscriptionExpiry(
        req.params.id,
        req.body.days,
        req.user!.email,
        req.body.reason
      );
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'SUBSCRIPTION_EXTENDED',
        targetType: 'subscription',
        targetId: req.params.id,
        details: req.body,
        ipAddress: req.ip || '',
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/:id/change-plan',
  requireRoles(['super_admin', 'admin']),
  validateBody(z.object({ planId: z.string().min(12), billingInterval: z.enum(['monthly', 'yearly', 'free']).default('monthly') })),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await activateSubscriptionPlan({
        subscriptionId: req.params.id,
        planId: req.body.planId,
        billingInterval: req.body.billingInterval,
        actor: req.user!.email,
        note: `Admin plan change by ${req.user!.email}`,
      });
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'SUBSCRIPTION_PLAN_CHANGED',
        targetType: 'subscription',
        targetId: req.params.id,
        details: req.body,
        ipAddress: req.ip || '',
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/:id/suspend',
  requireRoles(['super_admin', 'admin']),
  validateBody(z.object({ suspend: z.boolean(), reason: z.string().trim().min(3) })),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const sub = await setSubscriptionSuspension(
        req.params.id,
        req.body.suspend,
        req.user!.email,
        req.body.reason
      );
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: req.body.suspend ? 'SUBSCRIPTION_SUSPENDED' : 'SUBSCRIPTION_REACTIVATED',
        targetType: 'subscription',
        targetId: req.params.id,
        details: { reason: req.body.reason },
        ipAddress: req.ip || '',
      });
      res.json({ success: true, subscription: sub });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/:id/cancel',
  requireRoles(['super_admin', 'admin']),
  validateBody(z.object({ reason: z.string().trim().max(500).optional() })),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const sub = await cancelShopSubscription(
        req.params.id,
        req.user!.email,
        req.body.reason || 'Cancelled by administrator'
      );
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'SUBSCRIPTION_CANCELLED',
        targetType: 'subscription',
        targetId: req.params.id,
        details: { reason: req.body.reason },
        ipAddress: req.ip || '',
      });
      res.json({ success: true, subscription: sub });
    } catch (err) {
      next(err);
    }
  }
);

// ── Payments ─────────────────────────────────────────────────────────────────
router.get('/payments', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePagination(req.query as any);
    const status = String(req.query.status || '').trim();
    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;

    const [payments, total] = await Promise.all([
      PaymentModel.find(filter)
        .populate('userId', 'name email verificationStatus')
        .populate('shopId', 'name')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      PaymentModel.countDocuments(filter),
    ]);
    res.json({ payments, pagination: { page, limit, total } });
  } catch (err) {
    next(err);
  }
});

router.get('/payments/pending', async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const payments = await PaymentModel.find({ status: { $in: ['submitted', 'under_review'] } })
      .populate('userId', 'name email phone verificationStatus')
      .populate('shopId', 'name')
      .sort({ createdAt: 1 });
    res.json({ payments });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/payments/:paymentId/approve',
  requireRoles(['super_admin', 'admin', 'finance_manager']),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await approveSubmittedPayment({
        paymentId: req.params.paymentId,
        adminId: req.user!._id.toString(),
        adminEmail: req.user!.email,
        adminRole: req.user!.role,
        ipAddress: req.ip || '',
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/:paymentId/reject',
  requireRoles(['super_admin', 'admin', 'finance_manager']),
  validateBody(z.object({ rejectionReason: z.string().trim().min(5).max(1000) })),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await rejectSubmittedPayment({
        paymentId: req.params.paymentId,
        adminId: req.user!._id.toString(),
        adminEmail: req.user!.email,
        adminRole: req.user!.role,
        rejectionReason: req.body.rejectionReason,
        ipAddress: req.ip || '',
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/manual',
  requireRoles(['super_admin', 'admin', 'finance_manager']),
  validateBody(
    z.object({
      userId: z.string().min(12),
      shopId: z.string().min(12),
      planId: z.string().min(12),
      billingInterval: z.enum(['monthly', 'yearly']).default('monthly'),
      amount: z.number().min(0),
      method: z.enum(['cash', 'manual_bank_transfer', 'upi_manual']).default('cash'),
      transactionReference: z.string().trim().optional(),
      notes: z.string().trim().max(1000).optional(),
    })
  ),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await recordAdminManualPayment({
        ...req.body,
        adminId: req.user!._id.toString(),
        adminEmail: req.user!.email,
        adminRole: req.user!.role,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

// ── Licenses & Devices ───────────────────────────────────────────────────────
router.get('/licenses', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePagination(req.query as any);
    const [licenses, total] = await Promise.all([
      LicenseModel.find()
        .select('-lastSignedToken')
        .populate('userId', 'name email')
        .populate('shopId', 'name')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit),
      LicenseModel.countDocuments(),
    ]);
    res.json({ licenses, pagination: { page, limit, total } });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/licenses/:licenseId/revoke',
  requireRoles(['super_admin', 'admin']),
  validateBody(z.object({ reason: z.string().trim().min(5).max(500) })),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const license = await revokeLicense(req.params.licenseId, req.body.reason);
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'LICENSE_REVOKED',
        targetType: 'license',
        targetId: license._id.toString(),
        targetLabel: license.licenseKey,
        details: { reason: req.body.reason },
        ipAddress: req.ip || '',
      });
      res.json({ success: true, license });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/licenses/:licenseId/reinstate',
  requireRoles(['super_admin', 'admin']),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const license = await reinstateLicense(req.params.licenseId);
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'LICENSE_REINSTATED',
        targetType: 'license',
        targetId: license._id.toString(),
        targetLabel: license.licenseKey,
        ipAddress: req.ip || '',
      });
      res.json({ success: true, license });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/devices', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePagination(req.query as any);
    const [devices, total] = await Promise.all([
      DeviceModel.find()
        .select('-deviceSecretHash')
        .populate('userId', 'name email')
        .populate('shopId', 'name')
        .sort({ activatedAt: -1 })
        .skip(skip)
        .limit(limit),
      DeviceModel.countDocuments(),
    ]);
    res.json({ devices, pagination: { page, limit, total } });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/devices/:deviceId/deactivate',
  requireRoles(['super_admin', 'admin', 'support_staff']),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const device = await deactivateDevice(
        req.params.deviceId,
        req.body?.reason || `Deactivated by ${req.user!.email}`
      );
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'ADMIN_DEVICE_DEACTIVATED',
        targetType: 'device',
        targetId: device._id.toString(),
        targetLabel: device.deviceName,
        ipAddress: req.ip || '',
      });
      res.json({ success: true, device });
    } catch (err) {
      next(err);
    }
  }
);

// ── Coupons & Audit Logs ─────────────────────────────────────────────────────
router.get('/coupons', async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const coupons = await CouponModel.find().sort({ createdAt: -1 });
    res.json({ coupons });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/coupons',
  requireRoles(['super_admin', 'admin', 'finance_manager']),
  validateBody(
    z.object({
      code: z.string().trim().min(3).max(32),
      description: z.string().trim().max(300).optional(),
      discountType: z.enum(['percentage', 'fixed']),
      discountValue: z.number().min(1),
      maxUses: z.number().int().min(1).nullable().optional(),
    })
  ),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const coupon = await CouponModel.create(req.body);
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'COUPON_CREATED',
        targetType: 'coupon',
        targetId: coupon._id.toString(),
        targetLabel: coupon.code,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ success: true, coupon });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/audit-logs', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePagination(req.query as any);
    const filter: Record<string, unknown> = {};
    if (req.query.action) filter.action = { $regex: String(req.query.action), $options: 'i' };
    if (req.query.targetType) filter.targetType = String(req.query.targetType);

    const [logs, total] = await Promise.all([
      AuditLogModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      AuditLogModel.countDocuments(filter),
    ]);
    res.json({ logs, pagination: { page, limit, total } });
  } catch (err) {
    next(err);
  }
});

router.get('/settings', async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const settings = await PlatformSettingModel.findOne({ singletonKey: 'default' });
    res.json({ settings, database: getDatabaseHealth() });
  } catch (err) {
    next(err);
  }
});

export default router;

