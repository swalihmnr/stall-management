import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import { authenticateJwt } from '../../middleware/auth.js';
import { requireShopOwnership, ShopScopedRequest } from '../../middleware/shopOwnership.js';
import { validateBody } from '../../middleware/validate.js';
import { SubscriptionModel, PlanModel } from '../../models/index.js';
import {
  evaluateSubscriptionLifecycle,
  cancelShopSubscription,
} from '../../services/subscriptionService.js';
import { HttpError } from '../../middleware/errorHandler.js';

const router = Router();

const cancelSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

router.get(
  '/shop/:shopId',
  authenticateJwt,
  requireShopOwnership({ source: 'params', key: 'shopId' }),
  async (req: ShopScopedRequest, res: Response, next: NextFunction) => {
    try {
      const sub = await SubscriptionModel.findOne({ shopId: req.shop!._id });
      if (!sub) {
        throw new HttpError(404, 'Subscription not found for this shop', 'SUBSCRIPTION_NOT_FOUND');
      }
      const evaluated = await evaluateSubscriptionLifecycle(sub);
      const plan = await PlanModel.findById(evaluated.planId);
      res.json({ subscription: evaluated, plan });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/shop/:shopId/cancel',
  authenticateJwt,
  requireShopOwnership({ source: 'params', key: 'shopId' }),
  validateBody(cancelSchema),
  async (req: ShopScopedRequest, res: Response, next: NextFunction) => {
    try {
      const sub = await SubscriptionModel.findOne({ shopId: new Types.ObjectId(req.shop!._id) });
      if (!sub) {
        throw new HttpError(404, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND');
      }
      const cancelled = await cancelShopSubscription(
        sub._id.toString(),
        req.user!.email,
        req.body.reason || 'Cancelled by owner'
      );
      res.json({ success: true, subscription: cancelled });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

