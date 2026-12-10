import { Types } from 'mongoose';
import { ShopModel, PlanModel, SubscriptionModel, IShop } from '../models/index.js';
import { HttpError } from '../middleware/errorHandler.js';
import { issueShopLicense } from './licenseService.js';

export interface CreateShopInput {
  name: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  address?: {
    line1?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  };
  businessInfo?: {
    businessType?: string;
    gstNumber?: string;
    fssaiNumber?: string;
    notes?: string;
  };
}

/**
 * Registers a new Shop owned by a User.
 * A single user can own multiple shops, each with an independent Subscription and License.
 * Newly registered shops start on the Free plan automatically.
 */
export async function createShopForUser(userId: Types.ObjectId | string, input: CreateShopInput) {
  const uid = new Types.ObjectId(String(userId));

  const freePlan =
    (await PlanModel.findOne({ slug: 'free', isActive: true })) ||
    (await PlanModel.findOne({ isDefaultFree: true, isActive: true }));

  if (!freePlan) {
    throw new HttpError(500, 'Default Free Plan is not seeded in MongoDB.', 'MISSING_FREE_PLAN');
  }

  const shop = await ShopModel.create({
    ownerId: uid,
    name: input.name.trim(),
    contactName: (input.contactName || '').trim(),
    contactPhone: (input.contactPhone || '').trim(),
    contactEmail: (input.contactEmail || '').trim().toLowerCase(),
    address: {
      line1: input.address?.line1 || '',
      city: input.address?.city || '',
      state: input.address?.state || '',
      postalCode: input.address?.postalCode || '',
      country: input.address?.country || 'India',
    },
    businessInfo: {
      businessType: input.businessInfo?.businessType || 'Chicken & Poultry Retail',
      gstNumber: input.businessInfo?.gstNumber || '',
      fssaiNumber: input.businessInfo?.fssaiNumber || '',
      notes: input.businessInfo?.notes || '',
    },
    status: 'active',
  });

  const now = new Date();
  // Free plan stays active indefinitely (100-year period end)
  const farFuture = new Date(now.getTime() + 36500 * 86400 * 1000);

  const subscription = await SubscriptionModel.create({
    userId: uid,
    shopId: shop._id,
    planId: freePlan._id,
    planSlug: freePlan.slug,
    planName: freePlan.name,
    billingInterval: 'free',
    status: 'active',
    amount: 0,
    currency: freePlan.pricing.currency || 'INR',
    startDate: now,
    currentPeriodStart: now,
    currentPeriodEnd: farFuture,
    gracePeriodEnd: farFuture,
    history: [
      {
        action: 'SHOP_CREATED_FREE_PLAN',
        timestamp: now,
        actor: 'system',
        note: `Shop '${shop.name}' provisioned on ${freePlan.name}`,
        toStatus: 'active',
      },
    ],
  });

  const license = await issueShopLicense({
    userId: uid,
    shopId: shop._id,
    subscription,
    plan: freePlan,
  });

  return { shop, subscription, license };
}

export async function listUserShops(userId: Types.ObjectId | string) {
  const uid = new Types.ObjectId(String(userId));
  const shops = await ShopModel.find({ ownerId: uid, status: { $ne: 'archived' } }).sort({
    createdAt: -1,
  });

  const enriched = await Promise.all(
    shops.map(async (shop) => {
      const sub = await SubscriptionModel.findOne({ shopId: shop._id });
      return { shop, subscription: sub };
    })
  );

  return enriched;
}

export async function updateShopDetails(shop: IShop, updates: Partial<CreateShopInput>) {
  if (updates.name !== undefined) shop.name = updates.name.trim();
  if (updates.contactName !== undefined) shop.contactName = updates.contactName.trim();
  if (updates.contactPhone !== undefined) shop.contactPhone = updates.contactPhone.trim();
  if (updates.contactEmail !== undefined) shop.contactEmail = updates.contactEmail.trim().toLowerCase();
  if (updates.address) {
    shop.address = { ...shop.address, ...updates.address };
  }
  if (updates.businessInfo) {
    shop.businessInfo = { ...shop.businessInfo, ...updates.businessInfo };
  }
  await shop.save();
  return shop;
}

