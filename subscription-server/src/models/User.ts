import mongoose, { Schema, Document } from 'mongoose';

export type UserRole =
  | 'customer'
  | 'admin'
  | 'super_admin'
  | 'support_staff'
  | 'support_admin'
  | 'finance_manager';
export type AccountStatus = 'active' | 'suspended' | 'pending' | 'deleted';
export type VerificationStatus = 'unverified' | 'verified';
export type AuthProvider = 'local' | 'google' | 'both';

export interface IUser extends Document {
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  authProvider: AuthProvider;
  googleSub?: string | null;
  role: UserRole;
  permissions: string[];
  accountStatus: AccountStatus;
  verificationStatus: VerificationStatus;
  verifiedAt: Date | null;
  lastLoginAt: Date | null;
  deletedAt?: Date | null;
  adminNotes: string;
  legacyCustomerId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 255 },
    phone: { type: String, default: '', trim: true, maxlength: 32 },
    passwordHash: { type: String, default: '' },
    authProvider: { type: String, enum: ['local', 'google', 'both'], default: 'local' },
    googleSub: { type: String },
    role: {
      type: String,
      enum: ['customer', 'admin', 'super_admin', 'support_staff', 'support_admin', 'finance_manager'],
      default: 'customer',
      index: true,
    },
    permissions: { type: [String], default: [] },
    accountStatus: {
      type: String,
      enum: ['active', 'suspended', 'pending', 'deleted'],
      default: 'active',
      index: true,
    },
    verificationStatus: {
      type: String,
      enum: ['unverified', 'verified'],
      default: 'unverified',
      index: true,
    },
    verifiedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    adminNotes: { type: String, default: '', maxlength: 2000 },
    legacyCustomerId: { type: String, sparse: true, index: true },
  },
  { timestamps: true, collection: 'users' }
);

UserSchema.index({ createdAt: -1, _id: -1 });
UserSchema.index({ role: 1, accountStatus: 1, verificationStatus: 1 });
UserSchema.index(
  { googleSub: 1 },
  { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } }
);

export const UserModel = mongoose.models.User || mongoose.model<IUser>('User', UserSchema);

