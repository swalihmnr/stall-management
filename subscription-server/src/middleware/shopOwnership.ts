import { Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { AuthenticatedRequest } from './auth.js';
import { ShopModel, IShop } from '../models/index.js';

export interface ShopScopedRequest extends AuthenticatedRequest {
  shop?: IShop;
}

/**
 * Validates that the target shop exists and belongs to the authenticated user
 * (unless the caller is an admin when allowAdminOverride is enabled).
 * Prevents IDOR attacks across customer shops.
 */
export function requireShopOwnership(
  paramOrBodyField: { source: 'params' | 'body' | 'query'; key: string },
  allowAdminOverride = false
) {
  return async (req: ShopScopedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
        return;
      }

      const rawId =
        paramOrBodyField.source === 'params'
          ? req.params[paramOrBodyField.key]
          : paramOrBodyField.source === 'body'
          ? req.body?.[paramOrBodyField.key]
          : (req.query?.[paramOrBodyField.key] as string | undefined);

      if (!rawId || !mongoose.Types.ObjectId.isValid(rawId)) {
        res.status(400).json({ error: `Valid ${paramOrBodyField.key} is required`, code: 'INVALID_SHOP_ID' });
        return;
      }

      const shop = await ShopModel.findById(rawId);
      if (!shop) {
        res.status(404).json({ error: 'Shop not found', code: 'SHOP_NOT_FOUND' });
        return;
      }

      const isAdmin = ['super_admin', 'admin'].includes(req.user.role);
      const isOwner = shop.ownerId.toString() === req.user._id.toString();

      if (!isOwner && !(allowAdminOverride && isAdmin)) {
        res.status(403).json({
          error: 'Forbidden: You do not own this shop',
          code: 'SHOP_OWNERSHIP_DENIED',
        });
        return;
      }

      req.shop = shop;
      next();
    } catch (err) {
      next(err);
    }
  };
}

