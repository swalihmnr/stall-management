import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticateJwt, AuthenticatedRequest } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { otpLimiter } from '../../middleware/rateLimiter.js';
import { sanitizeUser } from '../../services/authService.js';
import { sendTemplatedEmail } from '../../services/emailService.js';
import { EmailTemplates } from '../../services/emailTemplates.js';
import { logAuditEvent } from '../../services/auditService.js';
import { HttpError } from '../../middleware/errorHandler.js';

const router = Router();

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(32).optional(),
});

const emailBackupSchema = z.object({
  recipientEmail: z.string().trim().email().max(255).optional(),
  folder: z.string().trim().min(1).max(64).optional(),
  isAuto: z.boolean().optional(),
  payload: z.object({
    sales: z.array(z.record(z.unknown())).max(25000),
    expenses: z.array(z.record(z.unknown())).max(25000),
    stock: z.array(z.record(z.unknown())).max(10000),
    settings: z.record(z.unknown()).optional(),
    lastUpdated: z.number().optional(),
  }),
});

router.get('/profile', authenticateJwt, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: sanitizeUser(req.user!) });
});

router.patch('/profile', authenticateJwt, validateBody(updateProfileSchema), async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (req.body.name !== undefined) user.name = req.body.name;
    if (req.body.phone !== undefined) user.phone = req.body.phone;
    await user.save();
    res.json({ success: true, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

/**
 * Transient local-backup email relay.
 * Never persists sales, expenses, or stock records to MongoDB Atlas.
 */
router.post(
  '/email-backup',
  authenticateJwt,
  otpLimiter,
  validateBody(emailBackupSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      const requestedRecipient = req.body.recipientEmail?.trim().toLowerCase();
      const ownEmail = user.email.toLowerCase();

      if (
        requestedRecipient &&
        requestedRecipient !== ownEmail &&
        user.verificationStatus !== 'verified'
      ) {
        throw new HttpError(
          403,
          'Verify your account email first before sending backups to a different recipient address.',
          'EMAIL_NOT_VERIFIED'
        );
      }

      const recipient = requestedRecipient || ownEmail;
      const { payload } = req.body;
      const shopName =
        typeof payload.settings?.shopName === 'string' && payload.settings.shopName.trim()
          ? payload.settings.shopName.trim()
          : 'Chicken Stall';

      const exportedAtIso = new Date().toISOString();
      const fileName = `chicken_stall_backup_${exportedAtIso.slice(0, 10)}.json`;
      const jsonContent = JSON.stringify(
        {
          sales: payload.sales,
          expenses: payload.expenses,
          stock: payload.stock,
          settings: payload.settings || { shopName },
          lastUpdated: payload.lastUpdated || Date.now(),
        },
        null,
        2
      );

      const folder = (req.body.folder || 'ChickenStallBackups').replace(/[\[\]]/g, '').trim() || 'ChickenStallBackups';

      const template = EmailTemplates.localDataBackupEmail({
        customerName: user.name || 'Shop Owner',
        shopName,
        folder,
        salesCount: payload.sales.length,
        expensesCount: payload.expenses.length,
        stockCount: payload.stock.length,
        fileName,
        exportedAtIso,
      });

      const sendRes = await sendTemplatedEmail(recipient, template, {
        folder,
        saveToDrive: true,
        attachments: [
          {
            filename: fileName,
            content: jsonContent,
            contentType: 'application/json',
          },
        ],
      });

      await logAuditEvent({
        actorId: user._id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'LOCAL_BACKUP_EMAILED',
        targetType: 'user',
        targetId: user._id.toString(),
        targetLabel: recipient,
        details: {
          sent: sendRes.sent,
          mode: req.body.isAuto ? 'automatic' : 'manual',
          folder,
          reason: sendRes.reason || null,
          salesCount: payload.sales.length,
          expensesCount: payload.expenses.length,
          stockCount: payload.stock.length,
        },
        ipAddress: req.ip || '',
      });

      if (!sendRes.sent) {
        const hint = sendRes.reason?.startsWith('google_script_failed')
          ? 'Email relay failed: Google Apps Script rejected non-OTP email or SMTP is not configured on the server.'
          : sendRes.reason === 'smtp_not_configured'
          ? 'Email transport is not configured on the server yet (configure SMTP_USER/SMTP_PASS or update Google Apps Script).'
          : 'Email delivery failed on the server.';

        return res.status(503).json({
          success: false,
          emailSent: false,
          reason: sendRes.reason,
          message: hint,
        });
      }

      res.json({
        success: true,
        emailSent: true,
        recipient,
        fileName,
        message: `Backup sent cleanly to ${recipient} (${payload.sales.length} sales, ${payload.expenses.length} expenses, ${payload.stock.length} stock entries).`,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

