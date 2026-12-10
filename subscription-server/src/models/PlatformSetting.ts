import mongoose, { Schema, Document } from 'mongoose';

export interface IPlatformSetting extends Document {
  singletonKey: string;
  saasName: string;
  supportEmail: string;
  currency: string;
  currencySymbol: string;
  defaultTrialDays: number;
  defaultGraceDays: number;
  offlineRefreshDays: number;
  timezone: string;
  razorpayEnabled: boolean;
  upiPaymentInstructions: string;
  updatedAt: Date;
}

const PlatformSettingSchema = new Schema<IPlatformSetting>(
  {
    singletonKey: { type: String, default: 'default', unique: true },
    saasName: { type: String, default: 'Chicken Stall Licensing Platform' },
    supportEmail: { type: String, default: 'support@chickenstall.com' },
    currency: { type: String, default: 'INR' },
    currencySymbol: { type: String, default: '₹' },
    defaultTrialDays: { type: Number, default: 14 },
    defaultGraceDays: { type: Number, default: 7 },
    offlineRefreshDays: { type: Number, default: 7 },
    timezone: { type: String, default: 'Asia/Kolkata' },
    razorpayEnabled: { type: Boolean, default: true },
    upiPaymentInstructions: {
      type: String,
      default: 'Pay via UPI or Bank Transfer and submit the 12-digit UTR reference for admin verification.',
    },
  },
  { timestamps: true, collection: 'platform_settings' }
);

export const PlatformSettingModel =
  mongoose.models.PlatformSetting ||
  mongoose.model<IPlatformSetting>('PlatformSetting', PlatformSettingSchema);

