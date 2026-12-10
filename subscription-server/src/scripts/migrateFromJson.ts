import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { seedInitialData } from '../config/seed.js';
import {
  UserModel,
  ShopModel,
  PlanModel,
  SubscriptionModel,
  PaymentModel,
} from '../models/index.js';
import { issueShopLicense } from '../services/licenseService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LEGACY_JSON_PATH = path.resolve(__dirname, '../../../server/data/saas_db.json');

function mapLegacyPlanSlug(legacyPlanId: string | undefined): string {
  switch (legacyPlanId) {
    case 'plan_starter':
      return 'basic';
    case 'plan_pro':
      return 'advanced';
    case 'plan_enterprise':
      return 'premium';
    default:
      return 'free';
  }
}

async function migrate() {
  if (!fs.existsSync(LEGACY_JSON_PATH)) {
    console.log('[Migrate] No legacy server/data/saas_db.json found. Nothing to migrate.');
    return;
  }

  await connectDatabase();
  await seedInitialData();

  const raw = JSON.parse(fs.readFileSync(LEGACY_JSON_PATH, 'utf8'));
  const legacyCustomers: any[] = raw.customers || [];
  const legacySubs: any[] = raw.subscriptions || [];
  const legacyPayments: any[] = raw.payments || [];

  let migratedUsers = 0;
  let migratedShops = 0;

  for (const c of legacyCustomers) {
    const email = String(c.email || '').toLowerCase().trim();
    if (!email) continue;

    let user = await UserModel.findOne({ email });
    if (!user) {
      user = await UserModel.create({
        name: c.name || 'Stall Owner',
        email,
        phone: c.phone || '',
        passwordHash: c.passwordHash,
        role: 'customer',
        accountStatus: c.status === 'suspended' ? 'suspended' : 'active',
        verificationStatus: c.isEmailVerified ? 'verified' : 'unverified',
        verifiedAt: c.emailVerifiedAt ? new Date(c.emailVerifiedAt) : null,
        adminNotes: c.adminNotes || '',
        legacyCustomerId: c.id,
      });
      migratedUsers += 1;
    }

    const shopName = (c.businessName || `${user.name}'s Stall`).trim();
    let shop = await ShopModel.findOne({ ownerId: user._id, name: shopName });
    if (!shop) {
      shop = await ShopModel.create({
        ownerId: user._id,
        name: shopName,
        contactName: user.name,
        contactPhone: user.phone,
        contactEmail: user.email,
        status: c.status === 'suspended' ? 'suspended' : 'active',
      });
      migratedShops += 1;
    }

    const legacySub = legacySubs.find((s) => s.customerId === c.id);
    const targetSlug = mapLegacyPlanSlug(legacySub?.planId || c.currentPlanId);
    const plan = (await PlanModel.findOne({ slug: targetSlug })) || (await PlanModel.findOne({ slug: 'free' }));
    if (!plan) continue;

    const existingSub = await SubscriptionModel.findOne({ shopId: shop._id });
    if (!existingSub) {
      const now = new Date();
      const sub = await SubscriptionModel.create({
        userId: user._id,
        shopId: shop._id,
        planId: plan._id,
        planSlug: plan.slug,
        planName: plan.name,
        billingInterval: legacySub?.billingInterval === 'yearly' ? 'yearly' : plan.slug === 'free' ? 'free' : 'monthly',
        status: legacySub?.status || 'active',
        amount: legacySub?.amount || 0,
        currency: 'INR',
        startDate: legacySub?.startDate ? new Date(legacySub.startDate) : now,
        currentPeriodStart: legacySub?.currentPeriodStart ? new Date(legacySub.currentPeriodStart) : now,
        currentPeriodEnd: legacySub?.currentPeriodEnd
          ? new Date(legacySub.currentPeriodEnd)
          : new Date(now.getTime() + 36500 * 86400 * 1000),
        gracePeriodEnd: legacySub?.gracePeriodEnd
          ? new Date(legacySub.gracePeriodEnd)
          : new Date(now.getTime() + 36500 * 86400 * 1000),
      });

      await issueShopLicense({ userId: user._id, shopId: shop._id, subscription: sub, plan });

      for (const lp of legacyPayments.filter((p) => p.customerId === c.id)) {
        const ref = lp.transactionReference || `MIG_${lp.id}`;
        const exists = await PaymentModel.findOne({ transactionReference: ref });
        if (!exists) {
          await PaymentModel.create({
            userId: user._id,
            shopId: shop._id,
            subscriptionId: sub._id,
            planId: plan._id,
            planName: lp.planName || plan.name,
            billingInterval: 'monthly',
            amount: Number(lp.amount) || 0,
            currency: 'INR',
            method: ['razorpay', 'upi_manual', 'manual_bank_transfer', 'cash'].includes(lp.paymentMethod)
              ? lp.paymentMethod
              : 'cash',
            status: lp.status || 'successful',
            transactionReference: ref,
            receiptNumber: lp.receiptNumber || `MIG-${ref}`,
            recordedBy: lp.recordedBy === 'admin' ? 'admin' : 'system',
            notes: lp.notes || 'Migrated from legacy JSON SaaS store',
          });
        }
      }
    }
  }

  console.log(`[Migrate] Completed cleanly. Users added: ${migratedUsers}, Shops added: ${migratedShops}`);
  await disconnectDatabase();
}

migrate().catch((err) => {
  console.error('[Migrate] Error:', err);
  process.exit(1);
});

