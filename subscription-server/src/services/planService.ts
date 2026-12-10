import { PlanModel, IPlan } from '../models/index.js';
import { HttpError } from '../middleware/errorHandler.js';

export async function listActivePlans(): Promise<IPlan[]> {
  return PlanModel.find({ isActive: true, isArchived: false }).sort({ displayOrder: 1 });
}

export async function listAllPlansAdmin(): Promise<IPlan[]> {
  return PlanModel.find({ isArchived: false }).sort({ displayOrder: 1 });
}

export async function createPlan(data: {
  slug: string;
  name: string;
  description?: string;
  pricing: { monthly: number; yearly: number; currency?: string };
  trialDays?: number;
  features: string[];
  deviceLimit: number;
  displayOrder?: number;
  isActive?: boolean;
}): Promise<IPlan> {
  const slug = data.slug.toLowerCase().trim();
  const existing = await PlanModel.findOne({ slug });
  if (existing) {
    throw new HttpError(409, `Plan slug '${slug}' already exists`, 'PLAN_SLUG_EXISTS');
  }
  return PlanModel.create({
    ...data,
    slug,
    pricing: {
      monthly: data.pricing.monthly,
      yearly: data.pricing.yearly,
      currency: data.pricing.currency || 'INR',
    },
  });
}

export async function updatePlan(
  planId: string,
  updates: Partial<{
    name: string;
    description: string;
    pricing: { monthly: number; yearly: number; currency?: string };
    trialDays: number;
    features: string[];
    deviceLimit: number;
    displayOrder: number;
    isActive: boolean;
  }>
): Promise<IPlan> {
  const plan = await PlanModel.findById(planId);
  if (!plan) {
    throw new HttpError(404, 'Plan not found', 'PLAN_NOT_FOUND');
  }

  if (updates.name !== undefined) plan.name = updates.name.trim();
  if (updates.description !== undefined) plan.description = updates.description;
  if (updates.pricing) {
    plan.pricing = {
      monthly: updates.pricing.monthly ?? plan.pricing.monthly,
      yearly: updates.pricing.yearly ?? plan.pricing.yearly,
      currency: updates.pricing.currency ?? plan.pricing.currency,
    };
  }
  if (updates.trialDays !== undefined) plan.trialDays = updates.trialDays;
  if (updates.features !== undefined) plan.features = updates.features;
  if (updates.deviceLimit !== undefined) plan.deviceLimit = updates.deviceLimit;
  if (updates.displayOrder !== undefined) plan.displayOrder = updates.displayOrder;
  if (updates.isActive !== undefined) plan.isActive = updates.isActive;

  await plan.save();
  return plan;
}

export async function archivePlan(planId: string): Promise<IPlan> {
  const plan = await PlanModel.findById(planId);
  if (!plan) {
    throw new HttpError(404, 'Plan not found', 'PLAN_NOT_FOUND');
  }
  if (plan.isDefaultFree) {
    throw new HttpError(400, 'Cannot archive the default Free Plan', 'PROTECTED_PLAN');
  }
  plan.isArchived = true;
  plan.isActive = false;
  await plan.save();
  return plan;
}

