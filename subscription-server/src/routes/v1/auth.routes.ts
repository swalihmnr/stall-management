import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validateBody } from '../../middleware/validate.js';
import { authLimiter, otpLimiter } from '../../middleware/rateLimiter.js';
import { authenticateJwt, AuthenticatedRequest } from '../../middleware/auth.js';
import {
  registerUser,
  loginUser,
  authenticateWithGoogle,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserSessions,
  sanitizeUser,
} from '../../services/authService.js';
import { env } from '../../config/env.js';
import { requestEmailOtp, confirmEmailOtp } from '../../services/emailService.js';

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  phone: z.string().trim().max(32).optional(),
  shopName: z.string().trim().min(2).max(150).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  deviceIdentifier: z.string().trim().max(160).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const confirmOtpSchema = z.object({
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

const googleAuthSchema = z
  .object({
    idToken: z.string().trim().min(20).optional(),
    accessToken: z.string().trim().min(20).optional(),
    shopName: z.string().trim().min(2).max(150).optional(),
    deviceIdentifier: z.string().trim().max(160).optional(),
  })
  .refine((d) => Boolean(d.idToken || d.accessToken), {
    message: 'Google idToken or accessToken is required',
  });

router.get('/providers', (_req: Request, res: Response) => {
  res.json({
    googleEnabled: env.googleClientIds.length > 0,
    googleWebClientId: env.googleWebClientId || null,
    googleAndroidClientId: env.googleAndroidClientId || null,
  });
});

router.post('/google', authLimiter, validateBody(googleAuthSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await authenticateWithGoogle({
      ...req.body,
      userAgent: req.headers['user-agent'] || '',
      ipAddress: req.ip || '',
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/register', authLimiter, validateBody(registerSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await registerUser({
      ...req.body,
      userAgent: req.headers['user-agent'] || '',
      ipAddress: req.ip || '',
    });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, validateBody(loginSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await loginUser({
      ...req.body,
      userAgent: req.headers['user-agent'] || '',
      ipAddress: req.ip || '',
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', authLimiter, validateBody(refreshSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await rotateRefreshToken(req.body.refreshToken, {
      userAgent: req.headers['user-agent'] || '',
      ipAddress: req.ip || '',
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await revokeRefreshToken(req.body?.refreshToken || '');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.post('/logout-all', authenticateJwt, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const revokedCount = await revokeAllUserSessions(req.user!._id.toString());
    res.json({ success: true, revokedCount });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticateJwt, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: sanitizeUser(req.user!) });
});

router.post('/verify-email/request-otp', authenticateJwt, otpLimiter, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const result = await requestEmailOtp(req.user!._id, req.user!.email);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/verify-email/confirm-otp', authenticateJwt, otpLimiter, validateBody(confirmOtpSchema), async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const result = await confirmEmailOtp(req.user!._id, req.body.otp);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;

