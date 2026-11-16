/**
 * Role-Based Access Control middleware enforcing specific admin roles.
 * Super Admin always has full access ('*').
 */
export function requireRole(allowedRoles = []) {
  return (req, res, next) => {
    if (!req.admin) {
      return res.status(401).json({ error: 'Unauthorized: Authentication required' });
    }

    if (req.admin.role === 'super_admin') {
      return next();
    }

    if (!allowedRoles.includes(req.admin.role)) {
      return res.status(403).json({
        error: `Forbidden: Action requires one of the following roles: ${allowedRoles.join(', ')}`,
      });
    }

    next();
  };
}

