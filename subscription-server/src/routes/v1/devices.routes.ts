import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticateJwt, AuthenticatedRequest } from '../../middleware/auth.js';
import { requireShopOwnership, ShopScopedRequest } from '../../middleware/shopOwnership.js';
import { validateBody } from '../../middleware/validate.js';
import {
  activateShopDevice,
  listShopDevices,
  deactivateDevice,
} from '../../services/deviceService.js';
import { logAuditEvent } from '../../services/auditService.js';

const router = Router();

const activateDeviceSchema = z.object({
  shopId: z.string().min(12),
  deviceIdentifier: z.string().trim().min(4).max(160),
  deviceName: z.string().trim().min(1).max(120).optional(),
  platform: z.enum(['web', 'android', 'ios', 'other']).default('web'),
});

router.post(
  '/activate',
  authenticateJwt,
  validateBody(activateDeviceSchema),
  requireShopOwnership({ source: 'body', key: 'shopId' }),
  async (req: ShopScopedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await activateShopDevice({
        userId: req.user!._id,
        shopId: req.shop!._id,
        deviceIdentifier: req.body.deviceIdentifier,
        deviceName: req.body.deviceName,
        platform: req.body.platform,
      });

      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'DEVICE_ACTIVATED',
        targetType: 'device',
        targetId: result.device._id.toString(),
        targetLabel: `${result.device.deviceName} (${result.device.platform})`,
        details: { shopId: req.shop!._id.toString(), activeCount: result.activeCount, maxDevices: result.maxDevices },
        ipAddress: req.ip || '',
      });

      res.json({
        success: true,
        device: {
          id: result.device._id,
          deviceIdentifier: result.device.deviceIdentifier,
          deviceName: result.device.deviceName,
          platform: result.device.platform,
          status: result.device.status,
          activatedAt: result.device.activatedAt,
          lastVerifiedAt: result.device.lastVerifiedAt,
        },
        deviceCredential: result.deviceCredential,
        activeCount: result.activeCount,
        maxDevices: result.maxDevices,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/shop/:shopId',
  authenticateJwt,
  requireShopOwnership({ source: 'params', key: 'shopId' }),
  async (req: ShopScopedRequest, res: Response, next: NextFunction) => {
    try {
      const devices = await listShopDevices(req.shop!._id.toString());
      res.json({ devices });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:deviceId/deactivate',
  authenticateJwt,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const device = await deactivateDevice(
        req.params.deviceId,
        req.body?.reason || 'Deactivated by shop owner',
        req.user!._id.toString()
      );
      await logAuditEvent({
        actorId: req.user!._id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'DEVICE_DEACTIVATED',
        targetType: 'device',
        targetId: device._id.toString(),
        targetLabel: device.deviceName,
        ipAddress: req.ip || '',
      });
      res.json({ success: true, device });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

