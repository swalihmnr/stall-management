import { Types } from 'mongoose';
import { AuditLogModel, AuditTargetType } from '../models/index.js';

export interface LogActionParams {
  actorId?: Types.ObjectId | string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: AuditTargetType;
  targetId: string;
  targetLabel?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}

export async function logAuditEvent(params: LogActionParams): Promise<void> {
  try {
    await AuditLogModel.create({
      actorId: params.actorId ? new Types.ObjectId(String(params.actorId)) : null,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      targetLabel: params.targetLabel || '',
      details: params.details || {},
      ipAddress: params.ipAddress || '',
    });
  } catch (err) {
    console.error('[AuditLog] Failed to persist audit entry:', err);
  }
}

