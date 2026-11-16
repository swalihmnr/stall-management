import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AdminUserModel, CustomerModel } from '../db.js';
import { createTrialSubscription } from './subscriptionService.js';
import { logAdminAction } from './auditService.js';

const JWT_SECRET = process.env.JWT_SECRET || 'chicken_stall_saas_jwt_secret_2026';
const ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || 'chicken_stall_admin_jwt_secret_2026';

/**
 * Signs customer authentication token (7-day validity).
 */
export function generateCustomerToken(customer) {
  return jwt.sign(
    {
      id: customer.id,
      email: customer.email,
      name: customer.name,
      businessName: customer.businessName,
      type: 'customer',
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

/**
 * Signs admin authentication token (24-hour validity).
 */
export function generateAdminToken(admin) {
  return jwt.sign(
    {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
      permissions: admin.permissions || [],
      type: 'admin',
    },
    ADMIN_JWT_SECRET,
    { expiresIn: '24h' }
  );
}

/**
 * Customer Registration: Creates customer account and automatically grants a 14-day Free Trial.
 */
export async function registerCustomer({ name, email, password, phone = '', businessName = '' }) {
  const normalizedEmail = email.toLowerCase().trim();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('A valid email address is required');
  }

  const existing = await CustomerModel.findOne({ email: normalizedEmail });
  if (existing) {
    throw new Error('An account with this email address already exists. Please log in.');
  }

  if (!password || password.length < 6) {
    throw new Error('Password must be at least 6 characters');
  }

  const salt = bcrypt.genSaltSync(10);
  const passwordHash = bcrypt.hashSync(password, salt);

  const customer = await CustomerModel.insertOne({
    name: (name || '').trim() || 'Stall Owner',
    email: normalizedEmail,
    phone: (phone || '').trim(),
    businessName: (businessName || '').trim() || 'Chicken Stall',
    passwordHash,
    status: 'active',
    devices: [],
    adminNotes: '',
  });

  // Provision 14-day Free Trial
  const subscription = await createTrialSubscription(customer);
  const token = generateCustomerToken(customer);

  return { customer, subscription, token };
}

/**
 * Customer Login.
 */
export async function loginCustomer(email, password) {
  const normalizedEmail = email.toLowerCase().trim();
  const customer = await CustomerModel.findOne({ email: normalizedEmail });
  if (!customer) {
    throw new Error('Invalid email or password');
  }

  if (customer.status === 'suspended') {
    throw new Error('This account has been suspended by administration. Please contact support.');
  }

  const isMatch = bcrypt.compareSync(password, customer.passwordHash);
  if (!isMatch) {
    throw new Error('Invalid email or password');
  }

  const token = generateCustomerToken(customer);
  return { customer, token };
}

/**
 * Admin Login.
 */
export async function loginAdmin(email, password, ipAddress = '') {
  const normalizedEmail = email.toLowerCase().trim();
  const admin = await AdminUserModel.findOne({ email: normalizedEmail });
  if (!admin) {
    throw new Error('Invalid administrator credentials');
  }

  if (admin.status !== 'active') {
    throw new Error('This administrator account is disabled');
  }

  const isMatch = bcrypt.compareSync(password, admin.passwordHash);
  if (!isMatch) {
    throw new Error('Invalid administrator credentials');
  }

  await AdminUserModel.updateById(admin.id, {
    lastLoginAt: new Date().toISOString(),
  });

  const token = generateAdminToken(admin);

  // Log successful admin login
  await logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    adminEmail: admin.email,
    adminRole: admin.role,
    action: 'ADMIN_LOGIN',
    targetType: 'admin',
    targetId: admin.id,
    targetLabel: admin.email,
    ipAddress,
  });

  return { admin, token };
}

