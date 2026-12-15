import mongoose, { Schema, Document, Types } from 'mongoose';

export type PaymentStatus =
  | 'pending'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'successful'
  | 'failed'
  | 'refunded';

export type PaymentMethod = 'razorpay' | 'upi_manual' | 'manual_bank_transfer' | 'cash';

export interface IPayment extends Document {
  userId: Types.ObjectId;
  shopId: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  planId: Types.ObjectId;
  planName: string;
  billingInterval: 'monthly' | 'yearly';
  amount: number;
  discountAmount: number;
  couponCode: string | null;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  idempotencyKey?: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  gatewaySignature?: string;
  webhookVerified: boolean;
  webhookEventId?: string;
  transactionReference: string;
  receiptNumber: string;
  recordedBy: 'system' | 'admin' | 'customer';
  recordedByAdminId?: Types.ObjectId | null;
  proofNote?: string | null;
  rejectionReason?: string | null;
  reviewedByAdminId?: Types.ObjectId | null;
  reviewedAt?: Date | null;
  notes?: string | null;
  notifiedEvents?: string[];
  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<IPayment>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    subscriptionId: { type: Schema.Types.ObjectId, ref: 'Subscription', required: true, index: true },
    planId: { type: Schema.Types.ObjectId, ref: 'Plan', required: true },
    planName: { type: String, required: true },
    billingInterval: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
    amount: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    couponCode: { type: String, default: null },
    currency: { type: String, default: 'INR' },
    method: {
      type: String,
      enum: ['razorpay', 'upi_manual', 'manual_bank_transfer', 'cash'],
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'submitted', 'under_review', 'approved', 'rejected', 'successful', 'failed', 'refunded'],
      default: 'pending',
      index: true,
    },
    idempotencyKey: { type: String, unique: true, sparse: true },
    gatewayOrderId: { type: String, index: true },
    gatewayPaymentId: { type: String, unique: true, sparse: true },
    gatewaySignature: { type: String },
    webhookVerified: { type: Boolean, default: false },
    webhookEventId: { type: String, unique: true, sparse: true },
    transactionReference: { type: String, required: true, unique: true, trim: true },
    receiptNumber: { type: String, required: true, unique: true },
    recordedBy: { type: String, enum: ['system', 'admin', 'customer'], default: 'customer' },
    recordedByAdminId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    proofNote: { type: String, default: null, maxlength: 1000 },
    rejectionReason: { type: String, default: null, maxlength: 1000 },
    reviewedByAdminId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    notes: { type: String, default: null, maxlength: 1000 },
    notifiedEvents: { type: [String], default: [] },
  },
  { timestamps: true, collection: 'payments' }
);

PaymentSchema.index({ createdAt: -1 });

export const PaymentModel = mongoose.models.Payment || mongoose.model<IPayment>('Payment', PaymentSchema);

