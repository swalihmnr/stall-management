import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import {
  authenticateAdminSession,
  verifyAdminCsrf,
  parseCookies,
  setAdminSessionCookies,
  clearAdminSessionCookies,
  ADMIN_REFRESH_COOKIE,
  ADMIN_CSRF_COOKIE,
} from '../../middleware/adminAuth.js';
import { AuthenticatedRequest } from '../../middleware/auth.js';
import { requireSuperAdmin } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { authLimiter, otpLimiter } from '../../middleware/rateLimiter.js';
import {
  requestAdminVerificationOtp,
  verifyAdminEmailOtp,
  refreshAdminSession,
  logoutAdminSession,
  inviteAdmin,
  generateCsrfToken,
} from '../../services/adminAuthService.js';
import { sanitizeUser } from '../../services/authService.js';
import { revokeAllUserSessions } from '../../services/authService.js';
import { logAuditEvent } from '../../services/auditService.js';
import { cacheService } from '../../services/cacheService.js';
import { UserModel } from '../../models/index.js';
import { HttpError } from '../../middleware/errorHandler.js';

const router = Router();

const requestVerificationSchema = z.object({
  email: z.string().trim().email('Valid administrator email is required'),
});

const verifyEmailSchema = z.object({
  email: z.string().trim().email(),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

const inviteAdminSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(255),
  role: z.enum(['admin', 'support_admin', 'support_staff', 'finance_manager', 'super_admin']),
});

const updateAdminStatusSchema = z.object({
  accountStatus: z.enum(['active', 'suspended']).optional(),
  role: z.enum(['admin', 'support_admin', 'support_staff', 'finance_manager', 'super_admin']).optional(),
  reason: z.string().trim().min(3).max(300).optional(),
});

router.post(
  '/request-verification',
  otpLimiter,
  validateBody(requestVerificationSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await requestAdminVerificationOtp({
        email: req.body.email,
        ipAddress: req.ip,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/verify-email',
  authLimiter,
  validateBody(verifyEmailSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const session = await verifyAdminEmailOtp({
        email: req.body.email,
        otp: req.body.otp,
        userAgent: req.headers['user-agent'],
        ipAddress: req.ip,
      });

      setAdminSessionCookies(res, session.accessToken, session.refreshToken, session.csrfToken);
      res.json({
        success: true,
        user: session.user,
        csrfToken: session.csrfToken,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/refresh', verifyAdminCsrf, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cookies = parseCookies(req);
    const rawRefresh = cookies[ADMIN_REFRESH_COOKIE];
    if (!rawRefresh) {
      res.status(401).json({ error: 'Refresh session cookie missing', code: 'NO_REFRESH_COOKIE' });
      return;
    }

    const rotated = await refreshAdminSession({
      rawRefreshToken: rawRefresh,
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    });

    setAdminSessionCookies(res, rotated.accessToken, rotated.refreshToken, rotated.csrfToken);
    res.json({
      success: true,
      user: rotated.user,
      csrfToken: rotated.csrfToken,
    });
  } catch (err) {
    clearAdminSessionCookies(res);
    next(err);
  }
});

router.post('/logout', verifyAdminCsrf, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const cookies = parseCookies(req);
    const rawRefresh = cookies[ADMIN_REFRESH_COOKIE];
    await logoutAdminSession({
      rawRefreshToken: rawRefresh,
      actor: req.user,
      ipAddress: req.ip,
    });
    clearAdminSessionCookies(res);
    res.json({ success: true, message: 'Signed out cleanly' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticateAdminSession, (req: AuthenticatedRequest, res: Response) => {
  const cookies = parseCookies(req);
  let csrfToken = cookies[ADMIN_CSRF_COOKIE];
  if (!csrfToken) {
    csrfToken = generateCsrfToken();
    res.cookie(ADMIN_CSRF_COOKIE, csrfToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
    });
  }

  res.json({
    user: sanitizeUser(req.user!),
    csrfToken,
  });
});

router.post(
  '/invite',
  authenticateAdminSession,
  verifyAdminCsrf,
  requireSuperAdmin,
  validateBody(inviteAdminSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await inviteAdmin({
        inviter: req.user!,
        name: req.body.name,
        email: req.body.email,
        role: req.body.role,
        ipAddress: req.ip,
      });
      res.status(201).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admins',
  authenticateAdminSession,
  requireSuperAdmin,
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const admins = await UserModel.find({
        role: { $in: ['super_admin', 'admin', 'support_admin', 'support_staff', 'finance_manager'] },
      })
        .select('-passwordHash')
        .sort({ createdAt: -1 })
        .lean();

      res.json({
        admins: admins.map((a: any) => ({
          id: a._id.toString(),
          name: a.name,
          email: a.email,
          role: a.role,
          status: a.accountStatus,
          accountStatus: a.accountStatus,
          verificationStatus: a.verificationStatus,
          lastLoginAt: a.lastLoginAt,
          createdAt: a.createdAt,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/admins/:adminId/status',
  authenticateAdminSession,
  verifyAdminCsrf,
  requireSuperAdmin,
  validateBody(updateAdminStatusSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { adminId } = req.params;
      if (!Types.ObjectId.isValid(adminId)) {
        throw new HttpError(400, 'Invalid admin ID', 'INVALID_ID');
      }
      if (req.user!._id.toString() === adminId) {
        throw new HttpError(400, 'Super Admin cannot suspend or demote their own active session', 'SELF_MODIFICATION_DENIED');
      }

      const target = await UserModel.findById(adminId);
      if (!target || target.role === 'customer') {
        throw new HttpError(404, 'Admin account not found', 'ADMIN_NOT_FOUND');
      }

      const prevRole = target.role;
      const prevStatus = target.accountStatus;
      if (req.body.accountStatus) target.accountStatus = req.body.accountStatus;
      if (req.body.role) target.role = req.body.role;
      await target.save();

      if (target.accountStatus === 'suspended') {
        await revokeAllUserSessions(target._id.toString());
      }

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'ADMIN_UPDATED',
        targetType: 'admin',
        targetId: target._id.toString(),
        targetLabel: target.email,
        details: {
          prevRole,
          nextRole: target.role,
          prevStatus,
          nextStatus: target.accountStatus,
          reason: req.body.reason || '',
        },
        ipAddress: req.ip,
      });

      await cacheService.invalidateUserCache(target._id.toString());
      res.json({ success: true, admin: sanitizeUser(target) });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

