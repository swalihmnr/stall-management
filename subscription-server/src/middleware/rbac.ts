import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth.js';
import { UserRole } from '../models/User.js';

const ADMIN_ROLES: UserRole[] = [
  'super_admin',
  'admin',
  'support_staff',
  'support_admin',
  'finance_manager',
];

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  super_admin: ['*'],
  admin: [
    'dashboard:read',
    'users:read',
    'users:write',
    'subscriptions:read',
    'subscriptions:write',
    'plans:read',
    'plans:write',
    'payments:read',
    'payments:write',
    'licenses:read',
    'licenses:write',
    'devices:read',
    'devices:write',
    'audit_logs:read',
    'email_verifications:read',
    'email_verifications:write',
  ],
  finance_manager: [
    'dashboard:read',
    'users:read',
    'subscriptions:read',
    'plans:read',
    'plans:write',
    'payments:read',
    'payments:write',
    'audit_logs:read',
  ],
  support_staff: [
    'dashboard:read',
    'users:read',
    'users:notes',
    'subscriptions:read',
    'licenses:read',
    'devices:read',
    'email_verifications:read',
    'email_verifications:write',
  ],
  support_admin: [
    'dashboard:read',
    'users:read',
    'users:notes',
    'subscriptions:read',
    'licenses:read',
    'devices:read',
    'email_verifications:read',
    'email_verifications:write',
  ],
};

export function hasPermission(role: UserRole, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[role] || [];
  return perms.includes('*') || perms.includes(permission);
}

export function requirePermission(permission: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
      return;
    }
    if (!hasPermission(req.user.role, permission)) {
      res.status(403).json({
        error: `Forbidden: missing permission '${permission}'`,
        code: 'FORBIDDEN',
      });
      return;
    }
    next();
  };
}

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

