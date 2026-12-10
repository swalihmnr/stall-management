import mongoose, { Schema, Document, Types } from 'mongoose';

export type AuditTargetType =
  | 'user'
  | 'shop'
  | 'plan'
  | 'subscription'
  | 'payment'
  | 'license'
  | 'device'
  | 'coupon'
  | 'admin'
  | 'setting'
  | 'system';

export interface IAuditLog extends Document {
  actorId: Types.ObjectId | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: AuditTargetType;
  targetId: string;
  targetLabel: string;
  details: Record<string, unknown>;
  ipAddress: string;
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    actorEmail: { type: String, required: true, trim: true },
    actorRole: { type: String, required: true, trim: true },
    action: { type: String, required: true, index: true },
    targetType: {
      type: String,
      enum: ['user', 'shop', 'plan', 'subscription', 'payment', 'license', 'device', 'coupon', 'admin', 'setting', 'system'],
      required: true,
      index: true,
    },
    targetId: { type: String, required: true, index: true },
    targetLabel: { type: String, default: '' },
    details: { type: Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_logs' }
);

AuditLogSchema.index({ createdAt: -1 });

export const AuditLogModel =
  mongoose.models.AuditLog || mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);

