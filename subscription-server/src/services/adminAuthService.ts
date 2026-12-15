import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { UserModel, IUser } from '../models/index.js';
import type { UserRole } from '../models/User.js';
import { HttpError } from '../middleware/errorHandler.js';
import { createOtpChallenge, verifyOtpChallenge, sendTemplatedEmail } from './emailService.js';
import { EmailTemplates } from './emailTemplates.js';
import {
  signAccessToken,
  createRefreshSession,
  rotateRefreshToken,
  revokeRefreshToken,
  sanitizeUser,
} from './authService.js';
import { logAuditEvent } from './auditService.js';
import { env } from '../config/env.js';
import { cacheService } from './cacheService.js';

const ADMIN_ROLES = new Set<UserRole>([
  'super_admin',
  'admin',
  'support_staff',
  'support_admin',
  'finance_manager',
]);

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export async function requestAdminVerificationOtp(input: {
  email: string;
  ipAddress?: string;
}): Promise<{
  success: boolean;
  message: string;
  expiresAt?: string;
  resendAfter?: string;
  devOtp?: string;
}> {
  const normalizedEmail = input.email.toLowerCase().trim();
  const genericResponse = {
    success: true,
    message:
      'If an authorized administrator account matches this email, a 6-digit verification code has been sent.',
  };

  const user = await UserModel.findOne({ email: normalizedEmail });
  if (!user || !ADMIN_ROLES.has(user.role) || user.accountStatus !== 'active') {
    await logAuditEvent({
      actorId: user?._id || null,
      actorEmail: normalizedEmail,
      actorRole: user?.role || 'anonymous',
      action: 'ADMIN_OTP_REQUEST_REJECTED_SILENT',
      targetType: 'admin',
      targetId: user?._id.toString() || normalizedEmail,
      targetLabel: normalizedEmail,
      details: {
        reason: !user
          ? 'unknown_email'
          : !ADMIN_ROLES.has(user.role)
          ? 'non_admin_role'
          : `account_${user.accountStatus}`,
      },
      ipAddress: input.ipAddress,
    });
    return genericResponse;
  }

  try {
    const challenge = await createOtpChallenge({
      userId: user._id,
      email: normalizedEmail,
      purpose: 'admin_login',
      recipientName: user.name,
    });

    await logAuditEvent({
      actorId: user._id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'ADMIN_OTP_REQUESTED',
      targetType: 'admin',
      targetId: user._id.toString(),
      targetLabel: user.email,
      details: { emailSent: challenge.emailSent },
      ipAddress: input.ipAddress,
    });

    return {
      ...genericResponse,
      expiresAt: challenge.expiresAt,
      resendAfter: challenge.resendAfter,
      ...(!env.isProduction && challenge.devOtp ? { devOtp: challenge.devOtp } : {}),
    };
  } catch (err) {
    if (err instanceof HttpError && err.code === 'OTP_COOLDOWN') {
      throw err;
    }
    throw err;
  }
}

export async function verifyAdminEmailOtp(input: {
  email: string;
  otp: string;
  userAgent?: string;
  ipAddress?: string;
}) {
  const normalizedEmail = input.email.toLowerCase().trim();
  const user = await UserModel.findOne({ email: normalizedEmail });

  if (!user || !ADMIN_ROLES.has(user.role)) {
    await logAuditEvent({
      actorId: user?._id || null,
      actorEmail: normalizedEmail,
      actorRole: user?.role || 'anonymous',
      action: 'ADMIN_LOGIN_UNAUTHORIZED',
      targetType: 'admin',
      targetId: normalizedEmail,
      targetLabel: normalizedEmail,
      ipAddress: input.ipAddress,
    });
    throw new HttpError(401, 'Invalid verification code or unauthorized account.', 'ADMIN_AUTH_FAILED');
  }

  if (user.accountStatus !== 'active') {
    throw new HttpError(403, 'Administrator account is suspended or deactivated.', 'ACCOUNT_UNAVAILABLE');
  }

  const verified = await verifyOtpChallenge({
    userId: user._id,
    email: normalizedEmail,
    purpose: 'admin_login',
    otp: input.otp,
  });

  if (user.verificationStatus !== 'verified') {
    user.verificationStatus = 'verified';
    user.verifiedAt = verified.verifiedAt;
  }
  user.lastLoginAt = new Date();
  await user.save();

  const accessToken = signAccessToken(user);
  const refresh = await createRefreshSession(user, {
    deviceIdentifier: 'admin-web-session',
    userAgent: input.userAgent,
    ipAddress: input.ipAddress,
  });
  const csrfToken = generateCsrfToken();

  await logAuditEvent({
    actorId: user._id,
    actorEmail: user.email,
    actorRole: user.role,
    action: 'ADMIN_OTP_LOGIN_SUCCESS',
    targetType: 'admin',
    targetId: user._id.toString(),
    targetLabel: user.email,
    ipAddress: input.ipAddress,
  });

  return {
    user: sanitizeUser(user),
    accessToken,
    refreshToken: refresh.rawToken,
    csrfToken,
  };
}

export async function refreshAdminSession(input: {
  rawRefreshToken: string;
  userAgent?: string;
  ipAddress?: string;
}) {
  const rotated = await rotateRefreshToken(input.rawRefreshToken, {
    userAgent: input.userAgent,
    ipAddress: input.ipAddress,
  });

  if (!ADMIN_ROLES.has(rotated.user.role as UserRole)) {
    throw new HttpError(403, 'Administrator role required', 'FORBIDDEN');
  }

  const csrfToken = generateCsrfToken();
  return {
    user: rotated.user,
    accessToken: rotated.tokens.accessToken,
    refreshToken: rotated.tokens.refreshToken,
    csrfToken,
  };
}

export async function logoutAdminSession(input: {
  rawRefreshToken?: string;
  actor?: IUser;
  ipAddress?: string;
}): Promise<void> {
  if (input.rawRefreshToken) {
    await revokeRefreshToken(input.rawRefreshToken);
  }
  if (input.actor) {
    await logAuditEvent({
      actorId: input.actor._id,
      actorEmail: input.actor.email,
      actorRole: input.actor.role,
      action: 'ADMIN_LOGOUT',
      targetType: 'admin',
      targetId: input.actor._id.toString(),
      targetLabel: input.actor.email,
      ipAddress: input.ipAddress,
    });
  }
}

export async function inviteAdmin(input: {
  inviter: IUser;
  name: string;
  email: string;
  role: 'admin' | 'support_admin' | 'support_staff' | 'finance_manager' | 'super_admin';
  ipAddress?: string;
}) {
  const normalizedEmail = input.email.toLowerCase().trim();
  const existing = await UserModel.findOne({ email: normalizedEmail });
  if (existing) {
    throw new HttpError(409, 'An account with this email already exists.', 'ACCOUNT_EXISTS');
  }

  // Generate high-entropy random secret password; invited admins sign in via email OTP verification.
  const randomSecret = crypto.randomBytes(32).toString('hex');
  const passwordHash = await bcrypt.hash(randomSecret, 12);

  const invited = await UserModel.create({
    name: input.name.trim(),
    email: normalizedEmail,
    phone: '',
    passwordHash,
    role: input.role,
    accountStatus: 'active',
    verificationStatus: 'unverified',
  });

  const tpl = EmailTemplates.adminInvitation({
    name: invited.name,
    email: invited.email,
    role: invited.role,
    invitedBy: input.inviter.name || input.inviter.email,
    adminUrl: env.adminUrl,
  });
  const delivery = await sendTemplatedEmail(invited.email, tpl);

  await logAuditEvent({
    actorId: input.inviter._id,
    actorEmail: input.inviter.email,
    actorRole: input.inviter.role,
    action: 'ADMIN_INVITED',
    targetType: 'admin',
    targetId: invited._id.toString(),
    targetLabel: invited.email,
    details: { assignedRole: invited.role, emailSent: delivery.sent },
    ipAddress: input.ipAddress,
  });

  await cacheService.invalidateUserCache(invited._id.toString());

  return {
    admin: sanitizeUser(invited),
    emailSent: delivery.sent,
  };
}

