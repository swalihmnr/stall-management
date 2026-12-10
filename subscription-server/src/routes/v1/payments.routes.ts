import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import {
  authenticateJwt,
  requireVerifiedEmail,
  AuthenticatedRequest,
} from '../../middleware/auth.js';
import { requireShopOwnership, ShopScopedRequest } from '../../middleware/shopOwnership.js';
import { validateBody } from '../../middleware/validate.js';
import { paymentLimiter } from '../../middleware/rateLimiter.js';
import { PaymentModel } from '../../models/index.js';
import {
  initiateGatewayCheckout,
  verifyGatewayCheckout,
  processRazorpayWebhook,
  submitManualPayment,
} from '../../services/paymentService.js';

const router = Router();

const checkoutSchema = z.object({
  shopId: z.string().min(12),
  planId: z.string().min(12),
  billingInterval: z.enum(['monthly', 'yearly']).default('monthly'),
  couponCode: z.string().trim().max(64).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

const verifyCheckoutSchema = z.object({
  shopId: z.string().min(12),
  orderId: z.string().min(6),
  razorpayPaymentId: z.string().min(4),
  razorpaySignature: z.string().min(10),
});

const manualSubmitSchema = z.object({
  shopId: z.string().min(12),
  planId: z.string().min(12),
  billingInterval: z.enum(['monthly', 'yearly']).default('monthly'),
  transactionReference: z.string().trim().min(3).max(128),
  method: z.enum(['upi_manual', 'manual_bank_transfer', 'cash']).default('upi_manual'),
  proofNote: z.string().trim().max(1000).optional(),
  couponCode: z.string().trim().max(64).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

/**
 * Signed Razorpay Webhook (mounted with express.raw({ type: 'application/json' }) before JSON parser).
 */
router.post('/webhook', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const signatureHeader = String(req.headers['x-razorpay-signature'] || '');
    const eventIdHeader = req.headers['x-razorpay-event-id']
      ? String(req.headers['x-razorpay-event-id'])
      : undefined;

    const result = await processRazorpayWebhook({
      rawBody,
      signatureHeader,
      eventIdHeader,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/checkout/order',
  authenticateJwt,
  requireVerifiedEmail,
  paymentLimiter,
  validateBody(checkoutSchema),
  requireShopOwnership({ source: 'body', key: 'shopId' }),
  async (req: ShopScopedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await initiateGatewayCheckout({
        userId: req.user!._id,
        shopId: req.body.shopId,
        planId: req.body.planId,
        billingInterval: req.body.billingInterval,
        couponCode: req.body.couponCode,
        idempotencyKey: req.body.idempotencyKey,
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/checkout/verify',
  authenticateJwt,
  requireVerifiedEmail,
  paymentLimiter,
  validateBody(verifyCheckoutSchema),
  requireShopOwnership({ source: 'body', key: 'shopId' }),
  async (req: ShopScopedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await verifyGatewayCheckout({
        userId: req.user!._id.toString(),
        shopId: req.body.shopId,
        orderId: req.body.orderId,
        razorpayPaymentId: req.body.razorpayPaymentId,
        razorpaySignature: req.body.razorpaySignature,
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/manual-submit',
  authenticateJwt,
  requireVerifiedEmail,
  paymentLimiter,
  validateBody(manualSubmitSchema),
  requireShopOwnership({ source: 'body', key: 'shopId' }),
  async (req: ShopScopedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await submitManualPayment({
        userId: req.user!._id.toString(),
        shopId: req.body.shopId,
        planId: req.body.planId,
        billingInterval: req.body.billingInterval,
        transactionReference: req.body.transactionReference,
        method: req.body.method,
        proofNote: req.body.proofNote,
        couponCode: req.body.couponCode,
        idempotencyKey: req.body.idempotencyKey,
      });
      res.status(201).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/history', authenticateJwt, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const shopId = req.query.shopId ? String(req.query.shopId) : null;
    const filter: Record<string, unknown> = { userId: req.user!._id };
    if (shopId && Types.ObjectId.isValid(shopId)) {
      filter.shopId = new Types.ObjectId(shopId);
    }
    const payments = await PaymentModel.find(filter).sort({ createdAt: -1 }).limit(100);
    res.json({ payments });
  } catch (err) {
    next(err);
  }
});

export default router;

