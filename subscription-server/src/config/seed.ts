import bcrypt from 'bcryptjs';
import { env } from './env.js';
import { UserModel, PlanModel, PlatformSettingModel, CouponModel } from '../models/index.js';

export const CANONICAL_PLANS = [
  {
    slug: 'free',
    name: 'Free Plan',
    description: 'Essential offline chicken stall operations: daily sales, stock management, basic expenses & today/yesterday/7-day reports.',
    pricing: { monthly: 0, yearly: 0, currency: 'INR' },
    trialDays: 0,
    deviceLimit: 1,
    isDefaultFree: true,
    isActive: true,
    isArchived: false,
    displayOrder: 1,
    features: [
      'basic_sales',
      'basic_expenses',
      'basic_stock',
      'basic_reports',
      'expense_categories',
      'offline_storage',
      'sales_counter',
      'stock_management',
      'expenses',
      'daily_briefing',
      'reports_basic',
    ],
  },
  {
    slug: 'basic',
    name: 'Basic Plan',
    description: 'Single-shop upgrade with 30-day & custom date reports, detailed exports, and scheduled email backups.',
    pricing: { monthly: 299, yearly: 2999, currency: 'INR' },
    trialDays: 14,
    deviceLimit: 2,
    isDefaultFree: false,
    isActive: true,
    isArchived: false,
    displayOrder: 2,
    features: [
      'basic_sales',
      'basic_expenses',
      'basic_stock',
      'basic_reports',
      'expense_categories',
      'offline_storage',
      'sales_counter',
      'stock_management',
      'expenses',
      'daily_briefing',
      'reports_basic',
      'date_filters_30d',
      'date_filters_custom',
      'export_data',
      'scheduled_backups',
    ],
  },
  {
    slug: 'advanced',
    name: 'Advanced Plan',
    description: 'Multi-counter chicken stalls with profit & payment breakdowns, expense category insights, and multi-device licensing.',
    pricing: { monthly: 699, yearly: 6999, currency: 'INR' },
    trialDays: 14,
    deviceLimit: 5,
    isDefaultFree: false,
    isActive: true,
    isArchived: false,
    displayOrder: 3,
    features: [
      'basic_sales',
      'basic_expenses',
      'basic_stock',
      'basic_reports',
      'expense_categories',
      'offline_storage',
      'sales_counter',
      'stock_management',
      'expenses',
      'daily_briefing',
      'reports_basic',
      'date_filters_30d',
      'date_filters_custom',
      'export_data',
      'scheduled_backups',
      'reports_advanced',
      'profit_loss_analytics',
      'multi_device',
    ],
  },
  {
    slug: 'premium',
    name: 'Premium Plan',
    description: 'Multi-branch poultry businesses with up to 15 counter devices, full analytics, and priority support.',
    pricing: { monthly: 1499, yearly: 14999, currency: 'INR' },
    trialDays: 14,
    deviceLimit: 15,
    isDefaultFree: false,
    isActive: true,
    isArchived: false,
    displayOrder: 4,
    features: [
      'basic_sales',
      'basic_expenses',
      'basic_stock',
      'basic_reports',
      'expense_categories',
      'offline_storage',
      'sales_counter',
      'stock_management',
      'expenses',
      'daily_briefing',
      'reports_basic',
      'date_filters_30d',
      'date_filters_custom',
      'export_data',
      'scheduled_backups',
      'reports_advanced',
      'profit_loss_analytics',
      'multi_device',
      'priority_support',
      'all',
    ],
  },
];

export async function seedInitialData(): Promise<void> {
  // 1. Seed PlatformSetting singleton
  const settingExists = await PlatformSettingModel.findOne({ singletonKey: 'default' });
  if (!settingExists) {
    await PlatformSettingModel.create({ singletonKey: 'default' });
  }

  // 2. Seed Super Admin if none exists
  const superAdminExists = await UserModel.findOne({ role: 'super_admin' });
  if (!superAdminExists) {
    const passwordHash = await bcrypt.hash(env.bootstrapSuperAdminPassword, 12);
    await UserModel.create({
      name: 'Platform Super Administrator',
      email: env.bootstrapSuperAdminEmail.toLowerCase().trim(),
      phone: '',
      passwordHash,
      role: 'super_admin',
      permissions: ['*'],
      accountStatus: 'active',
      verificationStatus: 'verified',
      verifiedAt: new Date(),
    });
    console.log(`[Seed] Created Super Admin: ${env.bootstrapSuperAdminEmail}`);
  }

  // 3. Seed canonical Free / Basic / Advanced / Premium plans idempotently
  for (const plan of CANONICAL_PLANS) {
    const existing = await PlanModel.findOne({ slug: plan.slug });
    if (!existing) {
      await PlanModel.create(plan);
    }
  }

  // 4. Seed default coupons idempotently
  const welcomeExists = await CouponModel.findOne({ code: 'WELCOME50' });
  if (!welcomeExists) {
    await CouponModel.create({
      code: 'WELCOME50',
      description: '50% launch discount for stall upgrades',
      discountType: 'percentage',
      discountValue: 50,
      maxUses: 1000,
      isActive: true,
    });
  }

  const flatExists = await CouponModel.findOne({ code: 'STALL100' });
  if (!flatExists) {
    await CouponModel.create({
      code: 'STALL100',
      description: 'Flat ₹100 off subscription upgrade',
      discountType: 'fixed',
      discountValue: 100,
      maxUses: 500,
      isActive: true,
    });
  }
}

