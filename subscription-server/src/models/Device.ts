import mongoose, { Schema, Document, Types } from 'mongoose';

export type DevicePlatform = 'web' | 'android' | 'ios' | 'other';
export type DeviceStatus = 'active' | 'deactivated' | 'revoked';

export interface IDevice extends Document {
  userId: Types.ObjectId;
  shopId: Types.ObjectId;
  licenseId: Types.ObjectId;
  deviceIdentifier: string;
  deviceSecretHash: string;
  deviceName: string;
  platform: DevicePlatform;
  status: DeviceStatus;
  activatedAt: Date;
  lastVerifiedAt: Date;
  deactivatedAt: Date | null;
  deactivationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const DeviceSchema = new Schema<IDevice>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    licenseId: { type: Schema.Types.ObjectId, ref: 'License', required: true, index: true },
    deviceIdentifier: { type: String, required: true, trim: true, maxlength: 160 },
    deviceSecretHash: { type: String, required: true },
    deviceName: { type: String, required: true, trim: true, maxlength: 120 },
    platform: {
      type: String,
      enum: ['web', 'android', 'ios', 'other'],
      default: 'web',
    },
    status: {
      type: String,
      enum: ['active', 'deactivated', 'revoked'],
      default: 'active',
      index: true,
    },
    activatedAt: { type: Date, default: () => new Date() },
    lastVerifiedAt: { type: Date, default: () => new Date() },
    deactivatedAt: { type: Date, default: null },
    deactivationReason: { type: String, default: null },
  },
  { timestamps: true, collection: 'devices' }
);

DeviceSchema.index({ shopId: 1, deviceIdentifier: 1 }, { unique: true });

export const DeviceModel = mongoose.models.Device || mongoose.model<IDevice>('Device', DeviceSchema);

