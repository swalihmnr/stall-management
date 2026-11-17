import jwt from 'jsonwebtoken';
import { CustomerModel } from '../db.js';

const JWT_SECRET = process.env.JWT_SECRET || 'chicken_stall_saas_jwt_secret_2026';

export async function customerAuthMiddleware(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized: Authentication token required' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);

    if (decoded.type !== 'customer') {
      return res.status(403).json({ error: 'Forbidden: Invalid token scope' });
    }

    const customer = await CustomerModel.findById(decoded.id);
    if (!customer) {
      return res.status(401).json({ error: 'Customer account not found' });
    }

    if (customer.status === 'suspended') {
      return res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
    }

    req.customer = customer;
    req.user = customer;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }
}

