import mongoose, { Schema, Document, Types } from 'mongoose';

export type SubscriptionStatus =
  | 'pending_payment'
  | 'payment_submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'expired'
  | 'suspended'
  | 'cancelled';

export type BillingInterval = 'monthly' | 'yearly' | 'free' | 'free_trial';

export interface ISubscriptionHistoryEvent {
  action: string;
  timestamp: Date;
  actor: string;
  note?: string;
  fromStatus?: SubscriptionStatus;
  toStatus?: SubscriptionStatus;
}

export interface ISubscription extends Document {
  userId: Types.ObjectId;
  shopId: Types.ObjectId;
  planId: Types.ObjectId;
  planSlug: string;
  planName: string;
  pendingPlanId?: Types.ObjectId | null;
  pendingBillingInterval?: BillingInterval | null;
  billingInterval: BillingInterval;
  status: SubscriptionStatus;
  amount: number;
  currency: string;
  startDate: Date;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  gracePeriodEnd: Date;
  cancelledAt: Date | null;
  cancelReason: string | null;
  rejectionReason: string | null;
  autoRenew: boolean;
  latestPaymentId: Types.ObjectId | null;
  history: ISubscriptionHistoryEvent[];
  createdAt: Date;
  updatedAt: Date;
}

const SubscriptionHistorySchema = new Schema<ISubscriptionHistoryEvent>(
  {
    action: { type: String, required: true },
    timestamp: { type: Date, default: () => new Date() },
    actor: { type: String, required: true },
    note: { type: String, default: '' },
    fromStatus: { type: String },
    toStatus: { type: String },
  },
  { _id: false }
);

const SubscriptionSchema = new Schema<ISubscription>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, unique: true },
    planId: { type: Schema.Types.ObjectId, ref: 'Plan', required: true, index: true },
    planSlug: { type: String, required: true },
    planName: { type: String, required: true },
    pendingPlanId: { type: Schema.Types.ObjectId, ref: 'Plan', default: null },
    pendingBillingInterval: {
      type: String,
      enum: ['monthly', 'yearly', 'free', 'free_trial', null],
      default: null,
    },
    billingInterval: {
      type: String,
      enum: ['monthly', 'yearly', 'free', 'free_trial'],
      default: 'free',
    },
    status: {
      type: String,
      enum: [
        'pending_payment',
        'payment_submitted',
        'under_review',
        'approved',
        'rejected',
        'trialing',
        'active',
        'past_due',
        'expired',
        'suspended',
        'cancelled',
      ],
      default: 'active',
      index: true,
    },
    amount: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: 'INR' },
    startDate: { type: Date, default: () => new Date() },
    currentPeriodStart: { type: Date, default: () => new Date() },
    currentPeriodEnd: { type: Date, required: true, index: true },
    gracePeriodEnd: { type: Date, required: true },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: null },
    rejectionReason: { type: String, default: null },
    autoRenew: { type: Boolean, default: false },
    latestPaymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null },
    history: { type: [SubscriptionHistorySchema], default: [] },
  },
  { timestamps: true, collection: 'subscriptions', optimisticConcurrency: true }
);

SubscriptionSchema.index({ status: 1, currentPeriodEnd: 1 });
SubscriptionSchema.index({ createdAt: -1, _id: -1 });

export const SubscriptionModel =
  mongoose.models.Subscription || mongoose.model<ISubscription>('Subscription', SubscriptionSchema);

