import { AuditLogModel } from '../db.js';

/**
 * Appends an immutable audit log for administrative and financial events.
 */
export async function logAdminAction({
  adminId,
  adminName,
  adminEmail,
  adminRole,
  action,
  targetType,
  targetId,
  targetLabel = '',
  details = {},
  ipAddress = '',
}) {
  try {
    const entry = await AuditLogModel.insertOne({
      adminId,
      adminName,
      adminEmail,
      adminRole,
      action,
      targetType,
      targetId,
      targetLabel,
      details,
      ipAddress,
      timestamp: new Date().toISOString(),
    });
    return entry;
  } catch (err) {
    console.error('[AuditService] Failed to log admin action:', err);
    return null;
  }
}

