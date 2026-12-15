import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import { authenticateAdminSession, verifyAdminCsrf } from '../../middleware/adminAuth.js';
import { AuthenticatedRequest } from '../../middleware/auth.js';
import { requirePermission, requireSuperAdmin } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { escapeRegex, listPlansWithSubscriberCounts } from '../../services/adminDashboardService.js';
import {
  activateSubscriptionPlan,
  extendSubscriptionExpiry,
  setSubscriptionSuspension,
  cancelShopSubscription,
} from '../../services/subscriptionService.js';
import { createPlan, updatePlan, archivePlan } from '../../services/planService.js';
import {
  approveSubmittedPayment,
  rejectSubmittedPayment,
  recordAdminManualPayment,
} from '../../services/paymentService.js';
import { revokeLicense, reinstateLicense } from '../../services/licenseService.js';
import { deactivateDevice } from '../../services/deviceService.js';
import { logAuditEvent } from '../../services/auditService.js';
import { cacheService } from '../../services/cacheService.js';
import { sendTemplatedEmail } from '../../services/emailService.js';
import { EmailTemplates } from '../../services/emailTemplates.js';
import {
  SubscriptionModel,
  PaymentModel,
  LicenseModel,
  DeviceModel,
  ShopModel,
  CouponModel,
  AuditLogModel,
  PlatformSettingModel,
  EmailVerificationModel,
  UserModel,
} from '../../models/index.js';
import { getDatabaseHealth } from '../../config/database.js';
import { HttpError } from '../../middleware/errorHandler.js';

const router = Router();
router.use(authenticateAdminSession);
router.use(verifyAdminCsrf);

function parsePageLimit(query: Record<string, unknown>, defaultLimit = 25) {
  const page = Math.max(1, Number(query.page || 1) || 1);
  const rawLimit = Number(query.limit || defaultLimit) || defaultLimit;
  const limit = Math.min(Math.max(rawLimit, 1), 100);
  return { page, limit };
}

// ── Subscriptions ─────────────────────────────────────────────────────────────

const assignSubSchema = z.object({
  shopId: z.string().min(12),
  planId: z.string().min(12),
  billingInterval: z.enum(['monthly', 'yearly', 'free']),
  reason: z.string().trim().min(3).max(400),
});

const patchSubSchema = z.object({
  action: z.enum(['change_plan', 'suspend', 'reactivate']),
  planId: z.string().optional(),
  billingInterval: z.enum(['monthly', 'yearly', 'free']).optional(),
  reason: z.string().trim().min(3).max(400),
  expectedUpdatedAt: z.string().optional(),
});

const extendSubSchema = z.object({
  additionalDays: z.coerce.number().int().min(1).max(3650),
  reason: z.string().trim().min(3).max(400),
  expectedUpdatedAt: z.string().optional(),
});

const cancelSubSchema = z.object({
  reason: z.string().trim().min(3).max(400),
  expectedUpdatedAt: z.string().optional(),
});

router.get(
  '/subscriptions',
  requirePermission('subscriptions:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(Math.max(Number(req.query.limit || 25), 1), 100);
      const search = req.query.search ? String(req.query.search).trim() : '';
      const status = req.query.status ? String(req.query.status).trim() : '';
      const planId = req.query.planId ? String(req.query.planId).trim() : '';
      const expiryFrom = req.query.expiryFrom ? String(req.query.expiryFrom) : '';
      const expiryTo = req.query.expiryTo ? String(req.query.expiryTo) : '';

      const match: Record<string, unknown> = {};
      if (status) match.status = status;
      if (planId) {
        if (Types.ObjectId.isValid(planId)) match.planId = new Types.ObjectId(planId);
        else match.planSlug = planId.toLowerCase();
      }
      if (expiryFrom || expiryTo) {
        const exp: Record<string, Date> = {};
        if (expiryFrom) exp.$gte = new Date(expiryFrom);
        if (expiryTo) {
          const d = new Date(expiryTo);
          d.setUTCHours(23, 59, 59, 999);
          exp.$lte = d;
        }
        match.currentPeriodEnd = exp;
      }

      const pipeline: any[] = [
        { $match: match },
        { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'user' } },
        { $lookup: { from: 'shops', localField: 'shopId', foreignField: '_id', as: 'shop' } },
        {
          $addFields: {
            customerName: { $ifNull: [{ $arrayElemAt: ['$user.name', 0] }, 'Unknown'] },
            customerEmail: { $ifNull: [{ $arrayElemAt: ['$user.email', 0] }, ''] },
            shopName: { $ifNull: [{ $arrayElemAt: ['$shop.name', 0] }, ''] },
          },
        },
      ];

      if (search) {
        const rx = new RegExp(escapeRegex(search), 'i');
        pipeline.push({
          $match: {
            $or: [{ customerEmail: rx }, { customerName: rx }, { shopName: rx }, { planName: rx }],
          },
        });
      }

      pipeline.push(
        { $sort: { updatedAt: -1, _id: -1 } },
        {
          $facet: {
            meta: [{ $count: 'total' }],
            items: [
              { $skip: (page - 1) * limit },
              { $limit: limit },
              {
                $project: {
                  id: { $toString: '$_id' },
                  userId: { $toString: '$userId' },
                  shopId: { $toString: '$shopId' },
                  planId: { $toString: '$planId' },
                  planSlug: 1,
                  planName: 1,
                  billingInterval: 1,
                  status: 1,
                  amount: 1,
                  currency: 1,
                  currentPeriodStart: 1,
                  currentPeriodEnd: 1,
                  gracePeriodEnd: 1,
                  cancelledAt: 1,
                  autoRenew: 1,
                  customerName: 1,
                  customerEmail: 1,
                  shopName: 1,
                  updatedAt: 1,
                  createdAt: 1,
                },
              },
            ],
          },
        }
      );

      const agg = await SubscriptionModel.aggregate(pipeline);
      const total = agg[0]?.meta?.[0]?.total || 0;
      res.json({
        subscriptions: agg[0]?.items || [],
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/subscriptions/:subscriptionId',
  requirePermission('subscriptions:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { subscriptionId } = req.params;
      if (!Types.ObjectId.isValid(subscriptionId)) {
        throw new HttpError(400, 'Invalid subscription ID', 'INVALID_ID');
      }
      const sub = await SubscriptionModel.findById(subscriptionId).lean();
      if (!sub) throw new HttpError(404, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND');

      const [user, shop] = await Promise.all([
        UserModel.findById(sub.userId).select('name email verificationStatus accountStatus').lean(),
        ShopModel.findById(sub.shopId).select('name contactEmail').lean(),
      ]);

      res.json({
        subscription: { ...sub, id: sub._id.toString(), version: sub.__v ?? 0 },
        user,
        shop,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions',
  requirePermission('subscriptions:write'),
  validateBody(assignSubSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const existing = await SubscriptionModel.findOne({ shopId: req.body.shopId });
      if (!existing) throw new HttpError(404, 'Shop subscription container not found', 'SUBSCRIPTION_NOT_FOUND');

      const result = await activateSubscriptionPlan({
        subscriptionId: existing._id,
        planId: req.body.planId,
        billingInterval: req.body.billingInterval,
        actor: req.user!.email,
        note: `Admin assigned plan: ${req.body.reason}`,
      });

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'SUBSCRIPTION_ASSIGNED',
        targetType: 'subscription',
        targetId: result.subscription._id.toString(),
        targetLabel: `${result.subscription.planName} (${result.subscription.billingInterval})`,
        details: { reason: req.body.reason, shopId: req.body.shopId },
        ipAddress: req.ip,
      });

      const owner = await UserModel.findById(result.subscription.userId).select('name email');
      if (owner?.email) {
        await sendTemplatedEmail(
          owner.email,
          EmailTemplates.subscriptionActivated({
            customerName: owner.name,
            planName: result.subscription.planName,
            billingInterval: result.subscription.billingInterval,
            expiresAt: result.subscription.currentPeriodEnd.toISOString(),
          })
        );
      }

      res.status(201).json({ success: true, subscription: result.subscription });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/subscriptions/:subscriptionId',
  requirePermission('subscriptions:write'),
  validateBody(patchSubSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { subscriptionId } = req.params;
      if (!Types.ObjectId.isValid(subscriptionId)) {
        throw new HttpError(400, 'Invalid subscription ID', 'INVALID_ID');
      }

      const { action, reason, planId, billingInterval, expectedUpdatedAt } = req.body;
      if (action === 'change_plan') {
        if (!planId) throw new HttpError(400, 'planId is required for change_plan', 'PLAN_ID_REQUIRED');
        const subBefore = await SubscriptionModel.findById(subscriptionId);
        if (!subBefore) throw new HttpError(404, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND');
        if (
          expectedUpdatedAt &&
          subBefore.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()
        ) {
          throw new HttpError(409, 'Subscription modified concurrently. Refresh and retry.', 'CONCURRENT_MODIFICATION');
        }
        const activated = await activateSubscriptionPlan({
          subscriptionId,
          planId,
          billingInterval: billingInterval || 'monthly',
          actor: req.user!.email,
          note: `Admin plan change: ${reason}`,
        });
        await logAuditEvent({
          actorId: req.user!._id,
          actorEmail: req.user!.email,
          actorRole: req.user!.role,
          action: 'SUBSCRIPTION_PLAN_CHANGED',
          targetType: 'subscription',
          targetId: subscriptionId,
          targetLabel: activated.subscription.planName,
          details: { reason, billingInterval: activated.subscription.billingInterval },
          ipAddress: req.ip,
        });
        res.json({ success: true, subscription: activated.subscription });
        return;
      }

      const updated = await setSubscriptionSuspension(
        subscriptionId,
        action === 'suspend',
        req.user!.email,
        reason,
        expectedUpdatedAt
      );

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: action === 'suspend' ? 'SUBSCRIPTION_SUSPENDED' : 'SUBSCRIPTION_REACTIVATED',
        targetType: 'subscription',
        targetId: subscriptionId,
        targetLabel: updated.planName,
        details: { reason },
        ipAddress: req.ip,
      });

      res.json({ success: true, subscription: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/:subscriptionId/extend',
  requirePermission('subscriptions:write'),
  validateBody(extendSubSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { subscriptionId } = req.params;
      if (!Types.ObjectId.isValid(subscriptionId)) {
        throw new HttpError(400, 'Invalid subscription ID', 'INVALID_ID');
      }

      const result = await extendSubscriptionExpiry(
        subscriptionId,
        req.body.additionalDays,
        req.user!.email,
        req.body.reason,
        req.body.expectedUpdatedAt
      );

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'SUBSCRIPTION_EXTENDED',
        targetType: 'subscription',
        targetId: subscriptionId,
        targetLabel: result.subscription.planName,
        details: {
          additionalDays: req.body.additionalDays,
          reason: req.body.reason,
          newEndDate: result.subscription.currentPeriodEnd.toISOString(),
        },
        ipAddress: req.ip,
      });

      const owner = await UserModel.findById(result.subscription.userId).select('name email');
      if (owner?.email) {
        await sendTemplatedEmail(
          owner.email,
          EmailTemplates.subscriptionRenewed({
            customerName: owner.name,
            planName: result.subscription.planName,
            newExpiresAt: result.subscription.currentPeriodEnd.toISOString(),
            note: req.body.reason,
          })
        );
      }

      res.json({ success: true, subscription: result.subscription, license: result.license });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/:subscriptionId/cancel',
  requirePermission('subscriptions:write'),
  validateBody(cancelSubSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { subscriptionId } = req.params;
      if (!Types.ObjectId.isValid(subscriptionId)) {
        throw new HttpError(400, 'Invalid subscription ID', 'INVALID_ID');
      }

      const updated = await cancelShopSubscription(
        subscriptionId,
        req.user!.email,
        req.body.reason,
        req.body.expectedUpdatedAt
      );

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'SUBSCRIPTION_CANCELLED',
        targetType: 'subscription',
        targetId: subscriptionId,
        targetLabel: updated.planName,
        details: { reason: req.body.reason },
        ipAddress: req.ip,
      });

      res.json({ success: true, subscription: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ── Plans ─────────────────────────────────────────────────────────────────────

const createPlanSchema = z.object({
  slug: z.string().trim().min(2).max(40).regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional(),
  pricing: z.object({
    monthly: z.coerce.number().min(0),
    yearly: z.coerce.number().min(0),
    currency: z.string().trim().max(8).optional(),
  }),
  trialDays: z.coerce.number().int().min(0).max(90).optional(),
  features: z.array(z.string().trim().min(1)),
  deviceLimit: z.coerce.number().int().min(1).max(100),
  displayOrder: z.coerce.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

const updatePlanSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  pricing: z
    .object({
      monthly: z.coerce.number().min(0),
      yearly: z.coerce.number().min(0),
      currency: z.string().trim().max(8).optional(),
    })
    .optional(),
  trialDays: z.coerce.number().int().min(0).max(90).optional(),
  features: z.array(z.string().trim().min(1)).optional(),
  deviceLimit: z.coerce.number().int().min(1).max(100).optional(),
  displayOrder: z.coerce.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

router.get(
  '/plans',
  requirePermission('plans:read'),
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const plans = await listPlansWithSubscriberCounts();
      res.json({ plans });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/plans',
  requirePermission('plans:write'),
  validateBody(createPlanSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const plan = await createPlan(req.body);
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'PLAN_CREATED',
        targetType: 'plan',
        targetId: plan._id.toString(),
        targetLabel: `${plan.name} (${plan.slug})`,
        details: { pricing: plan.pricing, deviceLimit: plan.deviceLimit },
        ipAddress: req.ip,
      });
      res.status(201).json({ success: true, plan });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/plans/:planId',
  requirePermission('plans:write'),
  validateBody(updatePlanSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { planId } = req.params;
      if (!Types.ObjectId.isValid(planId)) throw new HttpError(400, 'Invalid plan ID', 'INVALID_ID');

      // Note: Updating a plan applies to new purchases & renewals; historical subscriptions snapshot amount & billingInterval.
      const plan = await updatePlan(planId, req.body);
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'PLAN_UPDATED',
        targetType: 'plan',
        targetId: plan._id.toString(),
        targetLabel: plan.name,
        details: req.body,
        ipAddress: req.ip,
      });
      res.json({ success: true, plan });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/plans/:planId',
  requireSuperAdmin,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { planId } = req.params;
      if (!Types.ObjectId.isValid(planId)) throw new HttpError(400, 'Invalid plan ID', 'INVALID_ID');

      const activeSubs = await SubscriptionModel.countDocuments({
        planId: new Types.ObjectId(planId),
        status: { $in: ['active', 'trialing'] },
      });
      if (activeSubs > 0 && req.query.forceArchive !== 'true') {
        throw new HttpError(
          409,
          `Plan has ${activeSubs} active subscription(s). Deactivate it instead or pass forceArchive=true to archive safely without rewriting subscriber history.`,
          'PLAN_HAS_ACTIVE_SUBSCRIBERS'
        );
      }

      const archived = await archivePlan(planId);
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'PLAN_ARCHIVED',
        targetType: 'plan',
        targetId: archived._id.toString(),
        targetLabel: archived.name,
        ipAddress: req.ip,
      });
      res.json({ success: true, plan: archived });
    } catch (err) {
      next(err);
    }
  }
);

// ── Payments ──────────────────────────────────────────────────────────────────

const rejectPaymentSchema = z.object({
  rejectionReason: z.string().trim().min(5).max(500),
});

const manualPaymentSchema = z.object({
  userId: z.string().min(12),
  shopId: z.string().min(12).optional(),
  planId: z.string().min(12),
  billingInterval: z.enum(['monthly', 'yearly']),
  amount: z.coerce.number().min(0),
  method: z.enum(['cash', 'manual_bank_transfer', 'upi_manual']),
  transactionReference: z.string().trim().max(128).optional(),
  notes: z.string().trim().max(500).optional(),
});

router.get(
  '/payments',
  requirePermission('payments:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(Math.max(Number(req.query.limit || 25), 1), 100);
      const status = req.query.status ? String(req.query.status).trim() : '';
      const search = req.query.search ? String(req.query.search).trim() : '';

      const match: Record<string, unknown> = {};
      if (status) {
        if (status === 'successful') match.status = { $in: ['successful', 'approved'] };
        else match.status = status;
      }

      const pipeline: any[] = [
        { $match: match },
        { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'user' } },
        {
          $addFields: {
            customerName: { $ifNull: [{ $arrayElemAt: ['$user.name', 0] }, 'Customer'] },
            customerEmail: { $ifNull: [{ $arrayElemAt: ['$user.email', 0] }, ''] },
          },
        },
      ];

      if (search) {
        const rx = new RegExp(escapeRegex(search), 'i');
        pipeline.push({
          $match: {
            $or: [
              { receiptNumber: rx },
              { transactionReference: rx },
              { customerEmail: rx },
              { customerName: rx },
              { planName: rx },
            ],
          },
        });
      }

      pipeline.push(
        { $sort: { createdAt: -1, _id: -1 } },
        {
          $facet: {
            meta: [{ $count: 'total' }],
            items: [
              { $skip: (page - 1) * limit },
              { $limit: limit },
              {
                $project: {
                  id: { $toString: '$_id' },
                  userId: { $toString: '$userId' },
                  subscriptionId: { $toString: '$subscriptionId' },
                  planName: 1,
                  billingInterval: 1,
                  amount: 1,
                  currency: 1,
                  method: 1,
                  paymentMethod: '$method',
                  status: 1,
                  transactionReference: 1,
                  receiptNumber: 1,
                  rejectionReason: 1,
                  webhookVerified: 1,
                  createdAt: 1,
                  customerName: 1,
                  customerEmail: 1,
                },
              },
            ],
          },
        }
      );

      const agg = await PaymentModel.aggregate(pipeline);
      const total = agg[0]?.meta?.[0]?.total || 0;
      res.json({
        payments: agg[0]?.items || [],
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/pending',
  requirePermission('payments:read'),
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const pending = await PaymentModel.aggregate([
        { $match: { status: { $in: ['submitted', 'under_review'] } } },
        { $sort: { createdAt: -1 } },
        { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'user' } },
        {
          $project: {
            id: { $toString: '$_id' },
            userId: { $toString: '$userId' },
            subscriptionId: { $toString: '$subscriptionId' },
            planName: 1,
            billingInterval: 1,
            amount: 1,
            currency: 1,
            method: 1,
            paymentMethod: '$method',
            status: 1,
            transactionReference: 1,
            receiptNumber: 1,
            proofNote: 1,
            notes: 1,
            createdAt: 1,
            customerName: { $ifNull: [{ $arrayElemAt: ['$user.name', 0] }, 'Customer'] },
            customerEmail: { $ifNull: [{ $arrayElemAt: ['$user.email', 0] }, ''] },
            isEmailVerified: {
              $eq: [{ $arrayElemAt: ['$user.verificationStatus', 0] }, 'verified'],
            },
          },
        },
      ]);
      res.json({ payments: pending });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/:paymentId',
  requirePermission('payments:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!Types.ObjectId.isValid(req.params.paymentId)) {
        throw new HttpError(400, 'Invalid payment ID', 'INVALID_ID');
      }
      const payment = await PaymentModel.findById(req.params.paymentId).lean();
      if (!payment) throw new HttpError(404, 'Payment not found', 'PAYMENT_NOT_FOUND');
      res.json({ payment: { ...payment, id: payment._id.toString() } });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/:paymentId/approve',
  requirePermission('payments:write'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await approveSubmittedPayment({
        paymentId: req.params.paymentId,
        adminId: req.user!._id.toString(),
        adminEmail: req.user!.email,
        adminRole: req.user!.role,
        ipAddress: req.ip,
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/:paymentId/reject',
  requirePermission('payments:write'),
  validateBody(rejectPaymentSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await rejectSubmittedPayment({
        paymentId: req.params.paymentId,
        adminId: req.user!._id.toString(),
        adminEmail: req.user!.email,
        adminRole: req.user!.role,
        rejectionReason: req.body.rejectionReason,
        ipAddress: req.ip,
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/manual',
  requirePermission('payments:write'),
  validateBody(manualPaymentSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      let shopId = req.body.shopId;
      if (!shopId) {
        const shop = await ShopModel.findOne({ ownerId: req.body.userId }).sort({ createdAt: 1 });
        if (!shop) {
          throw new HttpError(404, 'No shop registered under this user', 'SHOP_NOT_FOUND');
        }
        shopId = shop._id.toString();
      }
      const result = await recordAdminManualPayment({
        ...req.body,
        shopId,
        adminId: req.user!._id.toString(),
        adminEmail: req.user!.email,
        adminRole: req.user!.role,
        ipAddress: req.ip,
      });
      res.status(201).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

// ── Licenses, Devices, Email Verifications, Shops, Coupons, Logs, Settings ───

router.get(
  '/licenses',
  requirePermission('licenses:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { page, limit } = parsePageLimit(req.query as any, 25);
      const search = req.query.search ? String(req.query.search).trim() : '';
      const status = req.query.status ? String(req.query.status).trim() : '';

      const match: Record<string, unknown> = {};
      if (status) match.status = status;

      const pipeline: any[] = [
        { $match: match },
        { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'user' } },
        { $lookup: { from: 'shops', localField: 'shopId', foreignField: '_id', as: 'shop' } },
        { $lookup: { from: 'plans', localField: 'planId', foreignField: '_id', as: 'plan' } },
        {
          $addFields: {
            customerEmail: { $ifNull: [{ $arrayElemAt: ['$user.email', 0] }, ''] },
            shopName: { $ifNull: [{ $arrayElemAt: ['$shop.name', 0] }, ''] },
            planName: { $ifNull: [{ $arrayElemAt: ['$plan.name', 0] }, '$planSlug'] },
          },
        },
      ];

      if (search) {
        const rx = new RegExp(escapeRegex(search), 'i');
        pipeline.push({
          $match: {
            $or: [{ licenseKey: rx }, { customerEmail: rx }, { shopName: rx }, { planName: rx }],
          },
        });
      }

      pipeline.push(
        { $sort: { updatedAt: -1, _id: -1 } },
        {
          $facet: {
            meta: [{ $count: 'total' }],
            items: [
              { $skip: (page - 1) * limit },
              { $limit: limit },
              {
                $project: {
                  id: { $toString: '$_id' },
                  licenseKey: 1,
                  planSlug: 1,
                  planName: 1,
                  status: 1,
                  maxDevices: 1,
                  expiresAt: 1,
                  offlineRefreshDeadline: 1,
                  revokedAt: 1,
                  revocationReason: 1,
                  customerEmail: 1,
                  shopName: 1,
                },
              },
            ],
          },
        }
      );

      const agg = await LicenseModel.aggregate(pipeline);
      const total = agg[0]?.meta?.[0]?.total || 0;
      res.json({
        licenses: agg[0]?.items || [],
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/licenses/:licenseId/revoke',
  requirePermission('licenses:write'),
  validateBody(z.object({ reason: z.string().trim().min(5).max(400) })),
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
        ipAddress: req.ip,
      });
      await cacheService.invalidateSubscriptionCache(license.subscriptionId?.toString(), license.userId.toString());
      res.json({ success: true, license });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/licenses/:licenseId/reinstate',
  requirePermission('licenses:write'),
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
        ipAddress: req.ip,
      });
      await cacheService.invalidateSubscriptionCache(license.subscriptionId?.toString(), license.userId.toString());
      res.json({ success: true, license });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/devices',
  requirePermission('devices:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { page, limit } = parsePageLimit(req.query as any, 25);
      const search = req.query.search ? String(req.query.search).trim() : '';
      const status = req.query.status ? String(req.query.status).trim() : '';
      const platform = req.query.platform ? String(req.query.platform).trim() : '';

      const match: Record<string, unknown> = {};
      if (status) match.status = status;
      if (platform) match.platform = platform;

      const pipeline: any[] = [
        { $match: match },
        { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'user' } },
        { $lookup: { from: 'shops', localField: 'shopId', foreignField: '_id', as: 'shop' } },
        {
          $addFields: {
            customerEmail: { $ifNull: [{ $arrayElemAt: ['$user.email', 0] }, ''] },
            shopName: { $ifNull: [{ $arrayElemAt: ['$shop.name', 0] }, ''] },
          },
        },
      ];

      if (search) {
        const rx = new RegExp(escapeRegex(search), 'i');
        pipeline.push({
          $match: {
            $or: [{ deviceName: rx }, { deviceIdentifier: rx }, { customerEmail: rx }, { shopName: rx }],
          },
        });
      }

      pipeline.push(
        { $sort: { lastSeenAt: -1, _id: -1 } },
        {
          $facet: {
            meta: [{ $count: 'total' }],
            items: [
              { $skip: (page - 1) * limit },
              { $limit: limit },
              {
                $project: {
                  id: { $toString: '$_id' },
                  deviceIdentifier: 1,
                  deviceName: 1,
                  platform: 1,
                  status: 1,
                  lastSeenAt: 1,
                  lastVerifiedAt: 1,
                  activatedAt: 1,
                  deactivatedAt: 1,
                  customerEmail: 1,
                  shopName: 1,
                },
              },
            ],
          },
        }
      );

      const agg = await DeviceModel.aggregate(pipeline);
      const total = agg[0]?.meta?.[0]?.total || 0;
      res.json({
        devices: agg[0]?.items || [],
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/devices/:deviceId/deactivate',
  requirePermission('devices:write'),
  validateBody(z.object({ reason: z.string().trim().min(3).max(300).optional() })),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const device = await deactivateDevice(
        req.params.deviceId,
        req.body.reason || 'Deactivated by administrator'
      );
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'DEVICE_DEACTIVATED',
        targetType: 'device',
        targetId: device._id.toString(),
        targetLabel: device.deviceName,
        details: { reason: req.body.reason || '' },
        ipAddress: req.ip,
      });
      await cacheService.invalidateUserCache(device.userId.toString());
      res.json({ success: true, device });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/email-verifications',
  requirePermission('email_verifications:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(Math.max(Number(req.query.limit || 20), 1), 100);
      const status = req.query.status ? String(req.query.status) : '';

      const userMatch: Record<string, unknown> = { role: 'customer' };
      if (status === 'unverified' || status === 'verified') {
        userMatch.verificationStatus = status;
      }

      const [challenges, unverifiedAgg] = await Promise.all([
        EmailVerificationModel.find({})
          .select('-otpHash')
          .sort({ createdAt: -1 })
          .limit(50)
          .lean(),
        UserModel.aggregate([
          { $match: userMatch },
          { $sort: { createdAt: -1, _id: -1 } },
          {
            $facet: {
              meta: [{ $count: 'total' }],
              items: [
                { $skip: (page - 1) * limit },
                { $limit: limit },
                {
                  $project: {
                    id: { $toString: '$_id' },
                    name: 1,
                    email: 1,
                    verificationStatus: 1,
                    verifiedAt: 1,
                    accountStatus: 1,
                    createdAt: 1,
                  },
                },
              ],
            },
          },
        ]),
      ]);

      const total = unverifiedAgg[0]?.meta?.[0]?.total || 0;
      res.json({
        users: unverifiedAgg[0]?.items || [],
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        challenges: challenges.map((c: any) => ({
          id: c._id.toString(),
          userId: c.userId.toString(),
          email: c.email,
          purpose: c.purpose,
          attempts: c.attempts,
          maxAttempts: c.maxAttempts,
          isUsed: c.isUsed,
          consumedAt: c.consumedAt,
          expiresAt: c.expiresAt,
          createdAt: c.createdAt,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/shops',
  requirePermission('users:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { page, limit } = parsePageLimit(req.query as any, 25);
      const search = req.query.search ? String(req.query.search).trim() : '';
      const pipeline: any[] = [
        { $lookup: { from: 'users', localField: 'ownerId', foreignField: '_id', as: 'owner' } },
        { $lookup: { from: 'subscriptions', localField: '_id', foreignField: 'shopId', as: 'sub' } },
        { $lookup: { from: 'licenses', localField: '_id', foreignField: 'shopId', as: 'lic' } },
        {
          $lookup: {
            from: 'devices',
            let: { sid: '$_id' },
            pipeline: [
              { $match: { $expr: { $and: [{ $eq: ['$shopId', '$$sid'] }, { $eq: ['$status', 'active'] }] } } },
              { $count: 'count' },
            ],
            as: 'devCount',
          },
        },
        {
          $addFields: {
            ownerName: { $ifNull: [{ $arrayElemAt: ['$owner.name', 0] }, ''] },
            ownerEmail: { $ifNull: [{ $arrayElemAt: ['$owner.email', 0] }, ''] },
            planName: { $ifNull: [{ $arrayElemAt: ['$sub.planName', 0] }, 'Free Plan'] },
            subscriptionStatus: { $ifNull: [{ $arrayElemAt: ['$sub.status', 0] }, 'active'] },
            licenseKey: { $ifNull: [{ $arrayElemAt: ['$lic.licenseKey', 0] }, null] },
            maxDevices: { $ifNull: [{ $arrayElemAt: ['$lic.maxDevices', 0] }, 1] },
            activeDeviceCount: { $ifNull: [{ $arrayElemAt: ['$devCount.count', 0] }, 0] },
          },
        },
      ];
      if (search) {
        const rx = new RegExp(escapeRegex(search), 'i');
        pipeline.push({
          $match: {
            $or: [{ name: rx }, { contactEmail: rx }, { ownerEmail: rx }, { ownerName: rx }],
          },
        });
      }
      pipeline.push(
        { $sort: { createdAt: -1, _id: -1 } },
        {
          $facet: {
            meta: [{ $count: 'total' }],
            items: [
              { $skip: (page - 1) * limit },
              { $limit: limit },
              {
                $project: {
                  id: { $toString: '$_id' },
                  name: 1,
                  contactName: 1,
                  contactEmail: 1,
                  contactPhone: 1,
                  address: 1,
                  status: 1,
                  createdAt: 1,
                  ownerName: 1,
                  ownerEmail: 1,
                  planName: 1,
                  subscriptionStatus: 1,
                  licenseKey: 1,
                  maxDevices: 1,
                  activeDeviceCount: 1,
                },
              },
            ],
          },
        }
      );
      const agg = await ShopModel.aggregate(pipeline);
      const total = agg[0]?.meta?.[0]?.total || 0;
      res.json({
        shops: agg[0]?.items || [],
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/coupons',
  requirePermission('plans:read'),
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const coupons = await CouponModel.find({}).sort({ createdAt: -1 }).lean();
      res.json({ coupons: coupons.map((c: any) => ({ ...c, id: c._id.toString() })) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/coupons',
  requirePermission('plans:write'),
  validateBody(
    z.object({
      code: z.string().trim().min(3).max(40),
      description: z.string().trim().max(300).optional(),
      discountType: z.enum(['percentage', 'fixed']),
      discountValue: z.coerce.number().positive(),
      maxUses: z.coerce.number().int().positive().nullable().optional(),
      validUntil: z.string().nullable().optional(),
    })
  ),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const coupon = await CouponModel.create({
        code: req.body.code.toUpperCase().trim(),
        description: req.body.description || '',
        discountType: req.body.discountType,
        discountValue: req.body.discountValue,
        maxUses: req.body.maxUses ?? null,
        validUntil: req.body.validUntil ? new Date(req.body.validUntil) : null,
      });
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'COUPON_CREATED',
        targetType: 'coupon',
        targetId: coupon._id.toString(),
        targetLabel: coupon.code,
        ipAddress: req.ip,
      });
      res.status(201).json({ success: true, coupon });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/audit-logs',
  requirePermission('audit_logs:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { page, limit } = parsePageLimit(req.query as any, 25);
      const action = req.query.action ? String(req.query.action).trim() : '';
      const targetTypeRaw = req.query.targetType ? String(req.query.targetType).trim() : '';
      const filter: Record<string, unknown> = {};
      if (action) filter.action = new RegExp(escapeRegex(action), 'i');
      if (targetTypeRaw) {
        filter.targetType = targetTypeRaw === 'customer' ? 'user' : targetTypeRaw;
      }

      const [total, logs] = await Promise.all([
        AuditLogModel.countDocuments(filter),
        AuditLogModel.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
      ]);

      res.json({
        logs: logs.map((l: any) => ({
          id: l._id.toString(),
          action: l.action,
          adminName: l.actorEmail,
          actorEmail: l.actorEmail,
          adminRole: l.actorRole,
          actorRole: l.actorRole,
          targetType: l.targetType,
          targetId: l.targetId,
          targetLabel: l.targetLabel,
          details: l.details,
          ipAddress: l.ipAddress,
          createdAt: l.createdAt,
        })),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/settings',
  requireSuperAdmin,
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const settings = await PlatformSettingModel.findOne({ singletonKey: 'default' }).lean();
      res.json({ settings, database: getDatabaseHealth(), cache: cacheService.getStats() });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/settings',
  requireSuperAdmin,
  validateBody(
    z.object({
      saasName: z.string().trim().min(2).max(120).optional(),
      supportEmail: z.string().trim().email().optional(),
      defaultTrialDays: z.coerce.number().int().min(0).max(90).optional(),
      defaultGraceDays: z.coerce.number().int().min(0).max(30).optional(),
      offlineRefreshDays: z.coerce.number().int().min(1).max(30).optional(),
      upiPaymentInstructions: z.string().trim().max(1000).optional(),
    })
  ),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const settings = await PlatformSettingModel.findOneAndUpdate(
        { singletonKey: 'default' },
        { $set: req.body },
        { new: true, upsert: true }
      );
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'PLATFORM_SETTINGS_UPDATED',
        targetType: 'setting',
        targetId: 'default',
        targetLabel: settings.saasName,
        details: req.body,
        ipAddress: req.ip,
      });
      res.json({ success: true, settings });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
