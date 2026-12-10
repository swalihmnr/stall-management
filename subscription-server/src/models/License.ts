import mongoose, { Schema, Document, Types } from 'mongoose';

export type LicenseStatus = 'active' | 'suspended' | 'expired' | 'revoked';

export interface ILicense extends Document {
  licenseKey: string;
  userId: Types.ObjectId;
  shopId: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  planId: Types.ObjectId;
  planSlug: string;
  planName: string;
  status: LicenseStatus;
  maxDevices: number;
  features: string[];
  issuedAt: Date;
  expiresAt: Date;
  gracePeriodExpiresAt: Date;
  offlineRefreshDeadline: Date;
  revokedAt: Date | null;
  revocationReason: string | null;
  lastSignedToken: string | null;
  keyId: string;
  createdAt: Date;
  updatedAt: Date;
}

const LicenseSchema = new Schema<ILicense>(
  {
    licenseKey: { type: String, required: true, unique: true, uppercase: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, unique: true },
    subscriptionId: { type: Schema.Types.ObjectId, ref: 'Subscription', required: true, index: true },
    planId: { type: Schema.Types.ObjectId, ref: 'Plan', required: true },
    planSlug: { type: String, required: true },
    planName: { type: String, required: true },
    status: {
      type: String,
      enum: ['active', 'suspended', 'expired', 'revoked'],
      default: 'active',
      index: true,
    },
    maxDevices: { type: Number, required: true, min: 1, default: 1 },
    features: { type: [String], default: [] },
    issuedAt: { type: Date, default: () => new Date() },
    expiresAt: { type: Date, required: true, index: true },
    gracePeriodExpiresAt: { type: Date, required: true },
    offlineRefreshDeadline: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revocationReason: { type: String, default: null },
    lastSignedToken: { type: String, default: null },
    keyId: { type: String, required: true },
  },
  { timestamps: true, collection: 'licenses' }
);

export const LicenseModel = mongoose.models.License || mongoose.model<ILicense>('License', LicenseSchema);

