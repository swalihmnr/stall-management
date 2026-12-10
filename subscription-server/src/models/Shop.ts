import mongoose, { Schema, Document, Types } from 'mongoose';

export type ShopStatus = 'active' | 'suspended' | 'archived';

export interface IShop extends Document {
  ownerId: Types.ObjectId;
  name: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  address: {
    line1: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  businessInfo: {
    businessType: string;
    gstNumber?: string;
    fssaiNumber?: string;
    notes?: string;
  };
  registrationDate: Date;
  status: ShopStatus;
  createdAt: Date;
  updatedAt: Date;
}

const ShopSchema = new Schema<IShop>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    contactName: { type: String, default: '', trim: true, maxlength: 120 },
    contactPhone: { type: String, default: '', trim: true, maxlength: 32 },
    contactEmail: { type: String, default: '', lowercase: true, trim: true, maxlength: 255 },
    address: {
      line1: { type: String, default: '', trim: true, maxlength: 250 },
      city: { type: String, default: '', trim: true, maxlength: 100 },
      state: { type: String, default: '', trim: true, maxlength: 100 },
      postalCode: { type: String, default: '', trim: true, maxlength: 20 },
      country: { type: String, default: 'India', trim: true, maxlength: 80 },
    },
    businessInfo: {
      businessType: { type: String, default: 'Chicken & Poultry Retail', trim: true, maxlength: 100 },
      gstNumber: { type: String, default: '', trim: true, maxlength: 32 },
      fssaiNumber: { type: String, default: '', trim: true, maxlength: 32 },
      notes: { type: String, default: '', maxlength: 1000 },
    },
    registrationDate: { type: Date, default: () => new Date() },
    status: {
      type: String,
      enum: ['active', 'suspended', 'archived'],
      default: 'active',
      index: true,
    },
  },
  { timestamps: true, collection: 'shops' }
);

ShopSchema.index({ ownerId: 1, name: 1 });

export const ShopModel = mongoose.models.Shop || mongoose.model<IShop>('Shop', ShopSchema);

