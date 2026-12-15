import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { UserModel, IUser } from '../models/index.js';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: string;
  type: 'access';
}

export interface AuthenticatedRequest extends Request {
  user?: IUser;
}

export async function authenticateJwt(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication token required', code: 'UNAUTHORIZED' });
      return;
    }

    const token = authHeader.slice(7).trim();
    const decoded = jwt.verify(token, env.jwtAccessSecret) as AccessTokenPayload;

    if (decoded.type !== 'access' || !decoded.sub) {
      res.status(401).json({ error: 'Invalid token type', code: 'INVALID_TOKEN' });
      return;
    }

    const user = await UserModel.findById(decoded.sub);
    if (!user) {
      res.status(401).json({ error: 'Account not found', code: 'ACCOUNT_NOT_FOUND' });
      return;
    }

    if (user.accountStatus === 'suspended' || user.accountStatus === 'deleted') {
      res.status(403).json({
        error: 'Your account has been suspended or deactivated by administration.',
        code: 'ACCOUNT_SUSPENDED',
      });
      return;
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired access token', code: 'TOKEN_EXPIRED' });
  }
}

export function requireVerifiedEmail(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    return;
  }
  if (req.user.verificationStatus !== 'verified') {
    res.status(403).json({
      error: 'Email verification is required before performing this operation.',
      code: 'EMAIL_NOT_VERIFIED',
    });
    return;
  }
  next();
}

