import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { sha256Hex } from '../config/crypto.js';
import { UserModel, RefreshTokenModel, IUser } from '../models/index.js';
import { HttpError } from '../middleware/errorHandler.js';
import { createShopForUser } from './shopService.js';
import { logAuditEvent } from './auditService.js';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export function sanitizeUser(user: IUser) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    accountStatus: user.accountStatus,
    verificationStatus: user.verificationStatus,
    verifiedAt: user.verifiedAt,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export function signAccessToken(user: IUser): string {
  const options: SignOptions = { expiresIn: env.jwtAccessExpiresIn as any };
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      type: 'access',
    },
    env.jwtAccessSecret,
    options
  );
}

export async function createRefreshSession(
  user: IUser,
  meta: { deviceIdentifier?: string; userAgent?: string; ipAddress?: string; familyId?: string }
): Promise<{ rawToken: string; tokenHash: string }> {
  const rawToken = `rt_${crypto.randomBytes(48).toString('base64url')}`;
  const tokenHash = sha256Hex(rawToken);
  const familyId = meta.familyId || `fam_${crypto.randomBytes(12).toString('hex')}`;
  const expiresAt = new Date(Date.now() + env.jwtRefreshExpiresDays * 86400 * 1000);

  await RefreshTokenModel.create({
    userId: user._id,
    tokenHash,
    familyId,
    deviceIdentifier: meta.deviceIdentifier || '',
    userAgent: meta.userAgent || '',
    ipAddress: meta.ipAddress || '',
    expiresAt,
  });

  return { rawToken, tokenHash };
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
  phone?: string;
  shopName?: string;
  userAgent?: string;
  ipAddress?: string;
}) {
  const normalizedEmail = input.email.toLowerCase().trim();
  const existing = await UserModel.findOne({ email: normalizedEmail });
  if (existing) {
    throw new HttpError(409, 'An account with this email address already exists.', 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await UserModel.create({
    name: input.name.trim(),
    email: normalizedEmail,
    phone: (input.phone || '').trim(),
    passwordHash,
    role: 'customer',
    accountStatus: 'active',
    verificationStatus: 'unverified',
  });

  // Optionally create initial shop (starts on Free tier; paid activation still requires email verification + verified payment)
  let initialShop = null;
  if (input.shopName && input.shopName.trim()) {
    initialShop = await createShopForUser(user._id, {
      name: input.shopName.trim(),
      contactName: user.name,
      contactEmail: user.email,
      contactPhone: user.phone,
    });
  }

  const accessToken = signAccessToken(user);
  const refresh = await createRefreshSession(user, {
    userAgent: input.userAgent,
    ipAddress: input.ipAddress,
  });

  await logAuditEvent({
    actorId: user._id,
    actorEmail: user.email,
    actorRole: user.role,
    action: 'USER_REGISTERED',
    targetType: 'user',
    targetId: user._id.toString(),
    targetLabel: user.email,
    details: { initialShopId: initialShop?.shop._id.toString() || null },
    ipAddress: input.ipAddress,
  });

  return {
    user: sanitizeUser(user),
    initialShop,
    tokens: {
      accessToken,
      refreshToken: refresh.rawToken,
      expiresIn: env.jwtAccessExpiresIn,
    },
  };
}

export async function loginUser(input: {
  email: string;
  password: string;
  deviceIdentifier?: string;
  userAgent?: string;
  ipAddress?: string;
}) {
  const normalizedEmail = input.email.toLowerCase().trim();
  const user = await UserModel.findOne({ email: normalizedEmail });
  if (!user) {
    throw new HttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.accountStatus === 'suspended') {
    throw new HttpError(403, 'Account has been suspended by administration.', 'ACCOUNT_SUSPENDED');
  }

  const ok = await bcrypt.compare(input.password, user.passwordHash);
  if (!ok) {
    throw new HttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const accessToken = signAccessToken(user);
  const refresh = await createRefreshSession(user, {
    deviceIdentifier: input.deviceIdentifier,
    userAgent: input.userAgent,
    ipAddress: input.ipAddress,
  });

  await logAuditEvent({
    actorId: user._id,
    actorEmail: user.email,
    actorRole: user.role,
    action: 'USER_LOGIN',
    targetType: 'user',
    targetId: user._id.toString(),
    targetLabel: user.email,
    ipAddress: input.ipAddress,
  });

  return {
    user: sanitizeUser(user),
    tokens: {
      accessToken,
      refreshToken: refresh.rawToken,
      expiresIn: env.jwtAccessExpiresIn,
    },
  };
}

/**
 * Implements strict Refresh Token Rotation with Reuse Detection.
 * If an already-revoked/rotated refresh token is replayed, the entire token family is revoked.
 */
export async function rotateRefreshToken(
  rawRefreshToken: string,
  meta: { userAgent?: string; ipAddress?: string }
): Promise<{ user: ReturnType<typeof sanitizeUser>; tokens: AuthTokens }> {
  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await RefreshTokenModel.findOne({ tokenHash });

  if (!existing) {
    throw new HttpError(401, 'Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  // Reuse detection!
  if (existing.revokedAt) {
    await RefreshTokenModel.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    throw new HttpError(
      401,
      'Refresh token reuse detected. All sessions in this family have been revoked.',
      'REFRESH_TOKEN_REUSE'
    );
  }

  if (new Date() > existing.expiresAt) {
    existing.revokedAt = new Date();
    await existing.save();
    throw new HttpError(401, 'Refresh token expired', 'REFRESH_TOKEN_EXPIRED');
  }

  const user = await UserModel.findById(existing.userId);
  if (!user || user.accountStatus === 'suspended') {
    existing.revokedAt = new Date();
    await existing.save();
    throw new HttpError(403, 'Account unavailable or suspended', 'ACCOUNT_UNAVAILABLE');
  }

  const next = await createRefreshSession(user, {
    familyId: existing.familyId,
    deviceIdentifier: existing.deviceIdentifier,
    userAgent: meta.userAgent,
    ipAddress: meta.ipAddress,
  });

  existing.revokedAt = new Date();
  existing.replacedByTokenHash = next.tokenHash;
  await existing.save();

  return {
    user: sanitizeUser(user),
    tokens: {
      accessToken: signAccessToken(user),
      refreshToken: next.rawToken,
      expiresIn: env.jwtAccessExpiresIn,
    },
  };
}

export async function revokeRefreshToken(rawRefreshToken: string): Promise<void> {
  if (!rawRefreshToken) return;
  const tokenHash = sha256Hex(rawRefreshToken);
  await RefreshTokenModel.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

export async function revokeAllUserSessions(userId: string): Promise<number> {
  const res = await RefreshTokenModel.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  return res.modifiedCount;
}

