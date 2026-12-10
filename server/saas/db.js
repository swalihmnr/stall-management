import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, '..', 'data');
const SAAS_DB_FILE = path.join(DATA_DIR, 'saas_db.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// In-memory collection storage backed by persistent JSON file
let saasStore = {
  adminUsers: [],
  customers: [],
  plans: [],
  subscriptions: [],
  payments: [],
  coupons: [],
  auditLogs: [],
  emailVerifications: [],
  settings: {
    saasName: 'Chicken Stall SaaS Platform',
    supportEmail: 'support@chickenstall.com',
    currency: 'INR',
    currencySymbol: '₹',
    defaultTrialDays: 14,
    defaultGraceDays: 7,
    timezone: 'Asia/Kolkata',
    razorpayKeyId: 'rzp_test_chickenstall',
    razorpayEnabled: true,
  },
};

// Load existing data if file exists
if (fs.existsSync(SAAS_DB_FILE)) {
  try {
    const raw = fs.readFileSync(SAAS_DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    saasStore = { ...saasStore, ...parsed };
  } catch (err) {
    console.error('[SaaS-DB] Error loading DB file:', err);
  }
}

function persistStore() {
  try {
    fs.writeFileSync(SAAS_DB_FILE, JSON.stringify(saasStore, null, 2), 'utf-8');
  } catch (err) {
    console.error('[SaaS-DB] Error writing DB file:', err);
  }
}

// Generic collection repository factory providing clean MongoDB-like API
function createCollection(collectionName) {
  return {
    async find(query = {}) {
      const items = saasStore[collectionName] || [];
      return items.filter((item) => {
        return Object.keys(query).every((k) => {
          if (query[k] && typeof query[k] === 'object' && query[k].$regex) {
            const re = new RegExp(query[k].$regex, query[k].$options || '');
            return re.test(String(item[k] || ''));
          }
          if (query[k] && typeof query[k] === 'object' && Array.isArray(query[k].$in)) {
            return query[k].$in.includes(item[k]);
          }
          return item[k] === query[k];
        });
      });
    },

    async findOne(query = {}) {
      const items = await this.find(query);
      return items[0] || null;
    },

    async findById(id) {
      return (saasStore[collectionName] || []).find((i) => i.id === id) || null;
    },

    async insertOne(doc) {
      const now = new Date().toISOString();
      const newDoc = {
        id: doc.id || `${collectionName.slice(0, 4)}_${crypto.randomBytes(8).toString('hex')}`,
        createdAt: doc.createdAt || now,
        updatedAt: now,
        ...doc,
      };
      if (!saasStore[collectionName]) saasStore[collectionName] = [];
      saasStore[collectionName].push(newDoc);
      persistStore();
      return newDoc;
    },

    async updateOne(query, update) {
      const item = await this.findOne(query);
      if (!item) return null;
      const $set = update.$set || update;
      Object.assign(item, $set, { updatedAt: new Date().toISOString() });
      persistStore();
      return item;
    },

    async updateById(id, update) {
      const item = await this.findById(id);
      if (!item) return null;
      const $set = update.$set || update;
      Object.assign(item, $set, { updatedAt: new Date().toISOString() });
      persistStore();
      return item;
    },

    async deleteById(id) {
      const idx = (saasStore[collectionName] || []).findIndex((i) => i.id === id);
      if (idx !== -1) {
        const deleted = saasStore[collectionName].splice(idx, 1)[0];
        persistStore();
        return deleted;
      }
      return null;
    },

    async count(query = {}) {
      const list = await this.find(query);
      return list.length;
    },
  };
}

export const AdminUserModel = createCollection('adminUsers');
export const CustomerModel = createCollection('customers');
export const PlanModel = createCollection('plans');
export const SubscriptionModel = createCollection('subscriptions');
export const PaymentModel = createCollection('payments');
export const CouponModel = createCollection('coupons');
export const AuditLogModel = createCollection('auditLogs');
export const EmailVerificationModel = createCollection('emailVerifications');

export const SettingsRepo = {
  async get() {
    return saasStore.settings;
  },
  async update(newSettings) {
    saasStore.settings = { ...saasStore.settings, ...newSettings };
    persistStore();
    return saasStore.settings;
  },
};

// ── Initial Seeding of Essential SaaS Records ────────────────────────────────
export async function seedInitialSaaSData() {
  // 1. Seed Super Admin if no admin exists
  const adminCount = await AdminUserModel.count();
  if (adminCount === 0) {
    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync('Admin@ChickenStall2026!', salt);

    await AdminUserModel.insertOne({
      id: 'adm_super_admin',
      name: 'Platform Super Administrator',
      email: 'admin@chickenstall.com',
      passwordHash,
      role: 'super_admin',
      permissions: ['*'],
      status: 'active',
      lastLoginAt: null,
    });
    console.log('[SaaS-DB] Seeded initial Super Admin: admin@chickenstall.com (password: Admin@ChickenStall2026!)');
  }

  // 2. Seed Default Plans if no plans exist
  const planCount = await PlanModel.count();
  if (planCount === 0) {
    const defaultPlans = [
      {
        id: 'plan_trial',
        name: 'Free Trial',
        slug: 'free-trial',
        description: 'Full feature trial for 14 days. Ideal for new chicken stall owners.',
        monthlyPrice: 0,
        yearlyPrice: 0,
        trialDays: 14,
        billingInterval: 'free_trial',
        maxDevices: 1,
        features: ['sales_counter', 'stock_management', 'expenses', 'daily_briefing', 'reports_basic'],
        entitlements: { maxDailySales: 500, scheduledEmailBackup: false },
        displayOrder: 1,
        isActive: true,
        isArchived: false,
      },
      {
        id: 'plan_starter',
        name: 'Starter Stall',
        slug: 'starter-stall',
        description: 'For standalone single-counter stalls wanting fast local sales & inventory tracking.',
        monthlyPrice: 299,
        yearlyPrice: 2999,
        trialDays: 0,
        billingInterval: 'monthly',
        maxDevices: 1,
        features: ['sales_counter', 'stock_management', 'expenses', 'daily_briefing', 'reports_basic', 'date_filters_30d', 'date_filters_custom', 'scheduled_backups'],
        entitlements: { maxDailySales: 1000, scheduledEmailBackup: true },
        displayOrder: 2,
        isActive: true,
        isArchived: false,
      },
      {
        id: 'plan_pro',
        name: 'Professional Stall',
        slug: 'professional-stall',
        description: 'High-volume stalls with multi-counter devices, advanced profit analysis and email archives.',
        monthlyPrice: 699,
        yearlyPrice: 6999,
        trialDays: 0,
        billingInterval: 'monthly',
        maxDevices: 3,
        features: ['sales_counter', 'stock_management', 'expenses', 'daily_briefing', 'reports_basic', 'date_filters_30d', 'date_filters_custom', 'reports_advanced', 'profit_loss_analytics', 'scheduled_backups', 'multi_device'],
        entitlements: { maxDailySales: 5000, scheduledEmailBackup: true, multiDeviceSync: true },
        displayOrder: 3,
        isActive: true,
        isArchived: false,
      },
      {
        id: 'plan_enterprise',
        name: 'Enterprise Multi-Branch',
        slug: 'enterprise',
        description: 'Multiple chicken stall outlets, unlimited counters, and priority business support.',
        monthlyPrice: 1499,
        yearlyPrice: 14999,
        trialDays: 0,
        billingInterval: 'yearly',
        maxDevices: 10,
        features: ['all'],
        entitlements: { maxDailySales: 99999, scheduledEmailBackup: true, multiDeviceSync: true, prioritySupport: true },
        displayOrder: 4,
        isActive: true,
        isArchived: false,
      },
    ];

    for (const plan of defaultPlans) {
      await PlanModel.insertOne(plan);
    }
    console.log(`[SaaS-DB] Seeded ${defaultPlans.length} subscription plans.`);
  }

  // 3. Seed Default Coupons if empty
  const couponCount = await CouponModel.count();
  if (couponCount === 0) {
    await CouponModel.insertOne({
      id: 'coup_welcome50',
      code: 'WELCOME50',
      discountType: 'percentage',
      discountValue: 50,
      validFrom: new Date().toISOString(),
      validUntil: '2027-12-31T23:59:59.000Z',
      maxUses: 1000,
      currentUses: 0,
      perCustomerLimit: 1,
      applicablePlanIds: [],
      isActive: true,
    });
    await CouponModel.insertOne({
      id: 'coup_stall100',
      code: 'STALL100',
      discountType: 'fixed',
      discountValue: 100,
      validFrom: new Date().toISOString(),
      validUntil: '2027-12-31T23:59:59.000Z',
      maxUses: 500,
      currentUses: 0,
      perCustomerLimit: 1,
      applicablePlanIds: [],
      isActive: true,
    });
    console.log('[SaaS-DB] Seeded initial promotional coupons: WELCOME50, STALL100');
  }
}

import { hasPostgres } from './postgres/pool.js';
import { runMigrations } from './postgres/migrations.js';

// Auto seed on boot
seedInitialSaaSData().catch((err) => console.error('[SaaS-DB] Seeding error:', err));

if (hasPostgres()) {
  runMigrations().catch((err) => console.error('[PostgreSQL] Migration startup error:', err.message));
}

