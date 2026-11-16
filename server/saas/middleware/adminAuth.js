import jwt from 'jsonwebtoken';
import { AdminUserModel } from '../db.js';

const ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || 'chicken_stall_admin_jwt_secret_2026';

export async function adminAuthMiddleware(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized: Admin authentication token required' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, ADMIN_JWT_SECRET);

    if (decoded.type !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Invalid token scope' });
    }

    const admin = await AdminUserModel.findById(decoded.id);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({ error: 'Admin account is inactive or not found' });
    }

    req.admin = admin;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired admin session token' });
  }
}

