import mongoose, { Schema, Document, Types } from 'mongoose';

export type VerificationPurpose =
  | 'customer_email_verification'
  | 'admin_login'
  | 'admin_invite';

export interface IEmailVerification extends Document {
  userId: Types.ObjectId;
  email: string;
  otpHash: string;
  purpose: VerificationPurpose;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  resendCooldownUntil: Date;
  isUsed: boolean;
  consumedAt?: Date | null;
  createdAt: Date;
}

const EmailVerificationSchema = new Schema<IEmailVerification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    otpHash: { type: String, required: true },
    purpose: {
      type: String,
      enum: ['customer_email_verification', 'admin_login', 'admin_invite'],
      default: 'customer_email_verification',
      index: true,
    },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    resendCooldownUntil: { type: Date, required: true },
    isUsed: { type: Boolean, default: false, index: true },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'email_verifications' }
);

EmailVerificationSchema.index({ email: 1, purpose: 1, createdAt: -1 });

export const EmailVerificationModel =
  mongoose.models.EmailVerification ||
  mongoose.model<IEmailVerification>('EmailVerification', EmailVerificationSchema);

