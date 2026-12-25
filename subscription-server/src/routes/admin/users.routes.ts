import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import { authenticateAdminSession, verifyAdminCsrf } from '../../middleware/adminAuth.js';
import { AuthenticatedRequest } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import {
  listAdminUsersPaginated,
  getAdminUserDetail,
} from '../../services/adminDashboardService.js';
import { revokeAllUserSessions, sanitizeUser } from '../../services/authService.js';
import { createOtpChallenge } from '../../services/emailService.js';
import { logAuditEvent } from '../../services/auditService.js';
import { cacheService } from '../../services/cacheService.js';
import { UserModel, SubscriptionModel, PaymentModel, LicenseModel } from '../../models/index.js';
import { HttpError } from '../../middleware/errorHandler.js';

const router = Router();
router.use(authenticateAdminSession);
router.use(verifyAdminCsrf);

const statusUpdateSchema = z.object({
  status: z.enum(['active', 'suspended', 'deleted']),
  reason: z.string().trim().min(3, 'Reason is required for status changes').max(500),
});

const manualVerifySchema = z.object({
  reason: z.string().trim().min(5, 'Mandatory audit reason is required (min 5 chars)').max(500),
});

const notesSchema = z.object({
  notes: z.string().max(2000),
});

router.get(
  '/',
  requirePermission('users:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await listAdminUsersPaginated({
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 25,
        search: req.query.search ? String(req.query.search) : undefined,
        verificationStatus: req.query.verificationStatus
          ? String(req.query.verificationStatus)
          : undefined,
        accountStatus: req.query.accountStatus ? String(req.query.accountStatus) : undefined,
        subscriptionStatus: req.query.subscriptionStatus
          ? String(req.query.subscriptionStatus)
          : undefined,
        planId: req.query.planId ? String(req.query.planId) : undefined,
        registeredFrom: req.query.registeredFrom ? String(req.query.registeredFrom) : undefined,
        registeredTo: req.query.registeredTo ? String(req.query.registeredTo) : undefined,
        expiryFrom: req.query.expiryFrom ? String(req.query.expiryFrom) : undefined,
        expiryTo: req.query.expiryTo ? String(req.query.expiryTo) : undefined,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:userId',
  requirePermission('users:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const detail = await getAdminUserDetail(req.params.userId);
      res.json(detail);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:userId/status',
  requirePermission('users:write'),
  validateBody(statusUpdateSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { userId } = req.params;
      if (!Types.ObjectId.isValid(userId)) {
        throw new HttpError(400, 'Invalid user ID', 'INVALID_ID');
      }

      const user = await UserModel.findById(userId);
      if (!user || user.role !== 'customer') {
        throw new HttpError(404, 'Customer user not found', 'USER_NOT_FOUND');
      }

      const prevStatus = user.accountStatus;
      user.accountStatus = req.body.status;
      if (req.body.status === 'deleted') {
        user.deletedAt = new Date();
      } else {
        user.deletedAt = null;
      }
      await user.save();

      if (req.body.status === 'suspended' || req.body.status === 'deleted') {
        await Promise.all([
          revokeAllUserSessions(user._id.toString()),
          LicenseModel.updateMany(
            { userId: user._id, status: { $ne: 'revoked' } },
            { $set: { status: 'suspended' } }
          ),
        ]);
      } else if (req.body.status === 'active') {
        const activeSubs = await SubscriptionModel.find({ userId: user._id, status: 'active' }).select('shopId');
        for (const sub of activeSubs) {
          await LicenseModel.updateMany(
            { shopId: sub.shopId, status: 'suspended' },
            { $set: { status: 'active' } }
          );
        }
      }

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: `USER_STATUS_${req.body.status.toUpperCase()}`,
        targetType: 'user',
        targetId: user._id.toString(),
        targetLabel: user.email,
        details: { fromStatus: prevStatus, toStatus: req.body.status, reason: req.body.reason },
        ipAddress: req.ip,
      });

      await cacheService.invalidateUserCache(user._id.toString());
      res.json({ success: true, user: sanitizeUser(user) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:userId/verify-manual',
  requirePermission('users:write'),
  validateBody(manualVerifySchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { userId } = req.params;
      if (!Types.ObjectId.isValid(userId)) {
        throw new HttpError(400, 'Invalid user ID', 'INVALID_ID');
      }

      const user = await UserModel.findById(userId);
      if (!user || user.role !== 'customer') {
        throw new HttpError(404, 'Customer user not found', 'USER_NOT_FOUND');
      }

      if (user.verificationStatus === 'verified') {
        res.json({ success: true, alreadyVerified: true, user: sanitizeUser(user) });
        return;
      }

      user.verificationStatus = 'verified';
      user.verifiedAt = new Date();
      await user.save();

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'USER_MANUALLY_VERIFIED',
        targetType: 'user',
        targetId: user._id.toString(),
        targetLabel: user.email,
        details: { reason: req.body.reason },
        ipAddress: req.ip,
      });

      await cacheService.invalidateUserCache(user._id.toString());
      res.json({ success: true, user: sanitizeUser(user) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:userId/resend-verification',
  requirePermission('email_verifications:write'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { userId } = req.params;
      if (!Types.ObjectId.isValid(userId)) {
        throw new HttpError(400, 'Invalid user ID', 'INVALID_ID');
      }

      const user = await UserModel.findById(userId);
      if (!user) throw new HttpError(404, 'User not found', 'USER_NOT_FOUND');

      if (user.verificationStatus === 'verified') {
        throw new HttpError(400, 'User email is already verified', 'ALREADY_VERIFIED');
      }

      const result = await createOtpChallenge({
        userId: user._id,
        email: user.email,
        purpose: 'customer_email_verification',
        recipientName: user.name,
        bypassCooldown: false,
      });

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'ADMIN_RESENT_VERIFICATION_EMAIL',
        targetType: 'user',
        targetId: user._id.toString(),
        targetLabel: user.email,
        details: { emailSent: result.emailSent },
        ipAddress: req.ip,
      });

      await cacheService.invalidateUserCache(user._id.toString());
      res.json({
        success: true,
        emailSent: result.emailSent,
        expiresAt: result.expiresAt,
        resendAfter: result.resendAfter,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:userId/notes',
  requirePermission('users:notes'),
  validateBody(notesSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { userId } = req.params;
      if (!Types.ObjectId.isValid(userId)) {
        throw new HttpError(400, 'Invalid user ID', 'INVALID_ID');
      }

      const user = await UserModel.findByIdAndUpdate(
        userId,
        { adminNotes: req.body.notes },
        { new: true }
      ).select('-passwordHash');
      if (!user) throw new HttpError(404, 'User not found', 'USER_NOT_FOUND');

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'USER_NOTES_UPDATED',
        targetType: 'user',
        targetId: user._id.toString(),
        targetLabel: user.email,
        ipAddress: req.ip,
      });

      await cacheService.invalidateUserCache(userId);
      res.json({ success: true, user: sanitizeUser(user) });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:userId/subscriptions',
  requirePermission('subscriptions:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!Types.ObjectId.isValid(req.params.userId)) {
        throw new HttpError(400, 'Invalid user ID', 'INVALID_ID');
      }
      const subscriptions = await SubscriptionModel.find({
        userId: new Types.ObjectId(req.params.userId),
      })
        .sort({ updatedAt: -1 })
        .lean();
      res.json({
        subscriptions: subscriptions.map((s: any) => ({ ...s, id: s._id.toString(), version: s.__v ?? 0 })),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:userId/payments',
  requirePermission('payments:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!Types.ObjectId.isValid(req.params.userId)) {
        throw new HttpError(400, 'Invalid user ID', 'INVALID_ID');
      }
      const payments = await PaymentModel.find({
        userId: new Types.ObjectId(req.params.userId),
      })
        .sort({ createdAt: -1 })
        .lean();
      res.json({
        payments: payments.map((p: any) => ({ ...p, id: p._id.toString() })),
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

