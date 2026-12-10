import mongoose, { Schema, Document } from 'mongoose';

export type PlanTierSlug = 'free' | 'basic' | 'advanced' | 'premium' | string;

export interface IPlan extends Document {
  slug: PlanTierSlug;
  name: string;
  description: string;
  pricing: {
    monthly: number;
    yearly: number;
    currency: string;
  };
  trialDays: number;
  features: string[];
  deviceLimit: number;
  isDefaultFree: boolean;
  isActive: boolean;
  isArchived: boolean;
  displayOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

const PlanSchema = new Schema<IPlan>(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 64 },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', maxlength: 500 },
    pricing: {
      monthly: { type: Number, required: true, min: 0, default: 0 },
      yearly: { type: Number, required: true, min: 0, default: 0 },
      currency: { type: String, default: 'INR', uppercase: true, maxlength: 8 },
    },
    trialDays: { type: Number, min: 0, default: 0 },
    features: { type: [String], default: [] },
    deviceLimit: { type: Number, required: true, min: 1, default: 1 },
    isDefaultFree: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true, index: true },
    isArchived: { type: Boolean, default: false, index: true },
    displayOrder: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'plans' }
);

export const PlanModel = mongoose.models.Plan || mongoose.model<IPlan>('Plan', PlanSchema);

