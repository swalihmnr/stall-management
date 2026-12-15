import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { UserModel, IUser } from '../models/index.js';
import type { AccessTokenPayload, AuthenticatedRequest } from './auth.js';

export const ADMIN_ACCESS_COOKIE = 'cs_admin_access';
export const ADMIN_REFRESH_COOKIE = 'cs_admin_refresh';
export const ADMIN_CSRF_COOKIE = 'cs_admin_csrf';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ALLOWED_ADMIN_ROLES = new Set([
  'super_admin',
  'admin',
  'support_staff',
  'support_admin',
  'finance_manager',
]);

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const cookies: Record<string, string> = {};
  if (!header) return cookies;

  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: (env.isProduction ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function setAdminSessionCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  csrfToken: string
): void {
  const accessMaxAge = 15 * 60 * 1000;
  const refreshMaxAge = env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000;

  res.cookie(ADMIN_ACCESS_COOKIE, accessToken, cookieOptions(accessMaxAge));
  res.cookie(ADMIN_REFRESH_COOKIE, refreshToken, cookieOptions(refreshMaxAge));
  res.cookie(ADMIN_CSRF_COOKIE, csrfToken, cookieOptions(refreshMaxAge));
}

export function clearAdminSessionCookies(res: Response): void {
  const clearOpts = {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: (env.isProduction ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
  };
  res.clearCookie(ADMIN_ACCESS_COOKIE, clearOpts);
  res.clearCookie(ADMIN_REFRESH_COOKIE, clearOpts);
  res.clearCookie(ADMIN_CSRF_COOKIE, clearOpts);
}

export async function authenticateAdminSession(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const cookies = parseCookies(req);
    const cookieToken = cookies[ADMIN_ACCESS_COOKIE];

    if (!cookieToken) {
      res.status(401).json({
        error: 'Admin session cookie missing or expired. Please sign in.',
        code: 'ADMIN_UNAUTHORIZED',
      });
      return;
    }

    const decoded = jwt.verify(cookieToken, env.jwtAccessSecret) as AccessTokenPayload;
    if (decoded.type !== 'access' || !decoded.sub) {
      res.status(401).json({ error: 'Invalid admin session token', code: 'INVALID_TOKEN' });
      return;
    }

    const user: IUser | null = await UserModel.findById(decoded.sub);
    if (!user) {
      res.status(401).json({ error: 'Admin account not found', code: 'ACCOUNT_NOT_FOUND' });
      return;
    }

    if (!ALLOWED_ADMIN_ROLES.has(user.role)) {
      res.status(403).json({ error: 'Forbidden: administrator privileges required', code: 'FORBIDDEN' });
      return;
    }

    if (user.accountStatus !== 'active') {
      res.status(403).json({
        error: 'Administrator account is suspended or inactive.',
        code: 'ACCOUNT_UNAVAILABLE',
      });
      return;
    }

    if (user.verificationStatus !== 'verified') {
      res.status(403).json({
        error: 'Administrator email verification is required.',
        code: 'EMAIL_NOT_VERIFIED',
      });
      return;
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({
      error: 'Invalid or expired admin session',
      code: 'ADMIN_SESSION_EXPIRED',
    });
  }
}

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAdminCsrf(req: Request, res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  // Enforce allowed origin when Origin header is present in production
  const origin = req.headers.origin;
  if (origin && env.isProduction && !env.allowedOrigins.includes(origin)) {
    res.status(403).json({ error: 'CSRF protection: untrusted origin', code: 'CSRF_ORIGIN_DENIED' });
    return;
  }

  const cookies = parseCookies(req);
  const csrfCookie = cookies[ADMIN_CSRF_COOKIE] || '';
  const csrfHeader = String(req.headers['x-csrf-token'] || '');

  if (!csrfCookie || !csrfHeader || !constantTimeMatch(csrfCookie, csrfHeader)) {
    res.status(403).json({
      error: 'CSRF verification failed. Refresh the page and retry.',
      code: 'CSRF_INVALID',
    });
    return;
  }

  next();
}

