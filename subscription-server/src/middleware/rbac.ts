import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth.js';
import { UserRole } from '../models/User.js';

const ADMIN_ROLES: UserRole[] = ['super_admin', 'admin', 'support_staff', 'finance_manager'];

export function requireRoles(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
      return;
    }

    if (req.user.role === 'super_admin') {
      next();
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Forbidden: requires role in [${allowedRoles.join(', ')}]`,
        code: 'FORBIDDEN',
      });
      return;
    }

    next();
  };
}

export const requireAnyAdmin = requireRoles(ADMIN_ROLES);

export function requireSuperAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    return;
  }
  if (req.user.role !== 'super_admin') {
    res.status(403).json({
      error: 'Forbidden: Super Admin role required',
      code: 'SUPER_ADMIN_REQUIRED',
    });
    return;
  }
  next();
}

