import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { getSigningKeys } from '../../config/crypto.js';
import { authenticateJwt } from '../../middleware/auth.js';
import { requireShopOwnership, ShopScopedRequest } from '../../middleware/shopOwnership.js';
import { validateBody } from '../../middleware/validate.js';
import {
  getFreshShopEntitlement,
  verifyEntitlementLocallyOnServer,
  SignedLicenseEntitlement,
} from '../../services/licenseService.js';
import { verifyDeviceCredential } from '../../services/deviceService.js';
import { DeviceModel, LicenseModel } from '../../models/index.js';

const router = Router();

const verifySchema = z.object({
  entitlement: z.record(z.unknown()),
  deviceIdentifier: z.string().optional(),
  deviceCredential: z.string().optional(),
});

/**
 * Distributes the RSA-2048 public key so Web and Mobile clients can verify offline entitlements.
 * Never exposes the private key.
 */
router.get('/public-key', (_req: Request, res: Response) => {
  const keys = getSigningKeys();
  res.json({
    keyId: keys.keyId,
    alg: 'RS256',
    publicKeyPem: keys.publicKeyPem,
  });
});

/**
 * Fetches & cryptographically signs the current license entitlement for an owned shop.
 */
router.get(
  '/shop/:shopId/entitlement',
  authenticateJwt,
  requireShopOwnership({ source: 'params', key: 'shopId' }),
  async (req: ShopScopedRequest, res: Response, next: NextFunction) => {
    try {
      const shopId = req.shop!._id.toString();
      const deviceIdentifier = req.query.deviceIdentifier
        ? String(req.query.deviceIdentifier).trim()
        : '';

      const [result, deviceRecord] = await Promise.all([
        getFreshShopEntitlement(shopId),
        deviceIdentifier
          ? DeviceModel.findOne({ shopId: req.shop!._id, deviceIdentifier }).lean()
          : Promise.resolve(null),
      ]);

      res.json({
        license: result.license,
        entitlement: result.entitlement,
        publicKeyPem: getSigningKeys().publicKeyPem,
        deviceStatus: deviceRecord?.status || 'unregistered',
        deviceDeactivated: Boolean(deviceRecord && deviceRecord.status === 'deactivated'),
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Online license & device credential verification endpoint.
 */
router.post('/verify', validateBody(verifySchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ent = req.body.entitlement as SignedLicenseEntitlement;
    const signatureValid = verifyEntitlementLocallyOnServer(ent);
    if (!signatureValid) {
      res.status(400).json({ valid: false, reason: 'INVALID_SIGNATURE' });
      return;
    }

    const license = await LicenseModel.findById(ent.id);
    if (!license) {
      res.status(404).json({ valid: false, reason: 'LICENSE_NOT_FOUND' });
      return;
    }

    let deviceValid = true;
    if (req.body.deviceIdentifier && req.body.deviceCredential) {
      deviceValid = await verifyDeviceCredential({
        shopId: license.shopId.toString(),
        deviceIdentifier: req.body.deviceIdentifier,
        deviceCredential: req.body.deviceCredential,
      });
    }

    const active = license.status === 'active' && new Date() <= license.gracePeriodExpiresAt;
    res.json({
      valid: active && deviceValid,
      signatureValid,
      deviceValid,
      licenseStatus: license.status,
      expiresAt: license.expiresAt,
      gracePeriodExpiresAt: license.gracePeriodExpiresAt,
    });
  } catch (err) {
    next(err);
  }
});

export default router;

