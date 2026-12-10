import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticateJwt, AuthenticatedRequest } from '../../middleware/auth.js';
import { requireShopOwnership, ShopScopedRequest } from '../../middleware/shopOwnership.js';
import { validateBody } from '../../middleware/validate.js';
import { createShopForUser, listUserShops, updateShopDetails } from '../../services/shopService.js';
import { logAuditEvent } from '../../services/auditService.js';

const router = Router();

const createShopSchema = z.object({
  name: z.string().trim().min(2).max(150),
  contactName: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().max(32).optional(),
  contactEmail: z.string().trim().email().optional().or(z.literal('')),
  address: z
    .object({
      line1: z.string().trim().max(250).optional(),
      city: z.string().trim().max(100).optional(),
      state: z.string().trim().max(100).optional(),
      postalCode: z.string().trim().max(20).optional(),
      country: z.string().trim().max(80).optional(),
    })
    .optional(),
  businessInfo: z
    .object({
      businessType: z.string().trim().max(100).optional(),
      gstNumber: z.string().trim().max(32).optional(),
      fssaiNumber: z.string().trim().max(32).optional(),
      notes: z.string().trim().max(1000).optional(),
    })
    .optional(),
});

const updateShopSchema = createShopSchema.partial();

router.get('/', authenticateJwt, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const shops = await listUserShops(req.user!._id);
    res.json({ shops });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticateJwt, validateBody(createShopSchema), async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const created = await createShopForUser(req.user!._id, req.body);
    await logAuditEvent({
      actorId: req.user!._id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'SHOP_CREATED',
      targetType: 'shop',
      targetId: created.shop._id.toString(),
      targetLabel: created.shop.name,
      ipAddress: req.ip || '',
    });
    res.status(201).json({ success: true, ...created });
  } catch (err) {
    next(err);
  }
});

router.get('/:shopId', authenticateJwt, requireShopOwnership({ source: 'params', key: 'shopId' }), async (req: ShopScopedRequest, res: Response) => {
  res.json({ shop: req.shop });
});

router.patch('/:shopId', authenticateJwt, requireShopOwnership({ source: 'params', key: 'shopId' }), validateBody(updateShopSchema), async (req: ShopScopedRequest, res: Response, next: NextFunction) => {
  try {
    const updated = await updateShopDetails(req.shop!, req.body);
    res.json({ success: true, shop: updated });
  } catch (err) {
    next(err);
  }
});

export default router;

