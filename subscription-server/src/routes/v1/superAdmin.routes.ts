import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { authenticateJwt, AuthenticatedRequest } from '../../middleware/auth.js';
import { requireSuperAdmin } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { UserModel, PlatformSettingModel } from '../../models/index.js';
import { createPlan, updatePlan, archivePlan } from '../../services/planService.js';
import { logAuditEvent } from '../../services/auditService.js';
import { HttpError } from '../../middleware/errorHandler.js';

const router = Router();
router.use(authenticateJwt, requireSuperAdmin);

const planCreateSchema = z.object({
  slug: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional(),
  pricing: z.object({
    monthly: z.number().min(0),
    yearly: z.number().min(0),
    currency: z.string().trim().max(8).default('INR'),
  }),
  trialDays: z.number().int().min(0).default(0),
  features: z.array(z.string()).default([]),
  deviceLimit: z.number().int().min(1).default(1),
  displayOrder: z.number().int().default(10),
  isActive: z.boolean().default(true),
});

const createAdminSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  role: z.enum(['admin', 'support_staff', 'finance_manager', 'super_admin']),
});

// ── Plan & Pricing Configuration ─────────────────────────────────────────────
router.post('/plans', validateBody(planCreateSchema), async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const plan = await createPlan(req.body);
    await logAuditEvent({
      actorId: req.user!._id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'PLAN_CREATED',
      targetType: 'plan',
      targetId: plan._id.toString(),
      targetLabel: plan.name,
      ipAddress: req.ip || '',
    });
    res.status(201).json({ success: true, plan });
  } catch (err) {
    next(err);
  }
});

router.put('/plans/:planId', validateBody(planCreateSchema.partial()), async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const plan = await updatePlan(req.params.planId, req.body);
    await logAuditEvent({
      actorId: req.user!._id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'PLAN_UPDATED',
      targetType: 'plan',
      targetId: plan._id.toString(),
      targetLabel: plan.name,
      details: req.body,
      ipAddress: req.ip || '',
    });
    res.json({ success: true, plan });
  } catch (err) {
    next(err);
  }
});

router.delete('/plans/:planId', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const plan = await archivePlan(req.params.planId);
    await logAuditEvent({
      actorId: req.user!._id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'PLAN_ARCHIVED',
      targetType: 'plan',
      targetId: plan._id.toString(),
      targetLabel: plan.name,
      ipAddress: req.ip || '',
    });
    res.json({ success: true, plan });
  } catch (err) {
    next(err);
  }
});

// ── Admin Account Management ─────────────────────────────────────────────────
router.get('/admins', async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const admins = await UserModel.find({
      role: { $in: ['super_admin', 'admin', 'support_staff', 'finance_manager'] },
    })
      .select('-passwordHash')
      .sort({ createdAt: -1 });
    res.json({ admins });
  } catch (err) {
    next(err);
  }
});

router.post('/admins', validateBody(createAdminSchema), async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const normalizedEmail = req.body.email.toLowerCase().trim();
    const exists = await UserModel.findOne({ email: normalizedEmail });
    if (exists) throw new HttpError(409, 'An account with this email already exists', 'EMAIL_EXISTS');

    const passwordHash = await bcrypt.hash(req.body.password, 12);
    const admin = await UserModel.create({
      name: req.body.name,
      email: normalizedEmail,
      passwordHash,
      role: req.body.role,
      permissions: req.body.role === 'super_admin' ? ['*'] : [req.body.role],
      accountStatus: 'active',
      verificationStatus: 'verified',
      verifiedAt: new Date(),
    });

    await logAuditEvent({
      actorId: req.user!._id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'ADMIN_CREATED',
      targetType: 'admin',
      targetId: admin._id.toString(),
      targetLabel: admin.email,
      details: { role: admin.role },
      ipAddress: req.ip || '',
    });

    res.status(201).json({
      success: true,
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        accountStatus: admin.accountStatus,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/admins/:adminId/status',
  validateBody(z.object({ accountStatus: z.enum(['active', 'suspended']) })),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (req.params.adminId === req.user!._id.toString()) {
        throw new HttpError(400, 'Cannot suspend your own super admin account', 'SELF_SUSPEND_DENIED');
      }
      const admin = await UserModel.findById(req.params.adminId).select('-passwordHash');
      if (!admin) throw new HttpError(404, 'Admin user not found', 'ADMIN_NOT_FOUND');

      admin.accountStatus = req.body.accountStatus;
      await admin.save();

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: `ADMIN_${req.body.accountStatus.toUpperCase()}`,
        targetType: 'admin',
        targetId: admin._id.toString(),
        targetLabel: admin.email,
        ipAddress: req.ip || '',
      });
      res.json({ success: true, admin });
    } catch (err) {
      next(err);
    }
  }
);

// ── Platform Settings ────────────────────────────────────────────────────────
router.put('/settings', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const allowedFields = [
      'saasName',
      'supportEmail',
      'defaultTrialDays',
      'defaultGraceDays',
      'offlineRefreshDays',
      'razorpayEnabled',
      'upiPaymentInstructions',
    ];
    const updates: Record<string, unknown> = {};
    for (const k of allowedFields) {
      if (req.body[k] !== undefined) updates[k] = req.body[k];
    }

    const settings = await PlatformSettingModel.findOneAndUpdate(
      { singletonKey: 'default' },
      { $set: updates },
      { new: true, upsert: true }
    );

    await logAuditEvent({
      actorId: req.user!._id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'PLATFORM_SETTINGS_UPDATED',
      targetType: 'setting',
      targetId: 'default',
      details: updates,
      ipAddress: req.ip || '',
    });

    res.json({ success: true, settings });
  } catch (err) {
    next(err);
  }
});

export default router;

