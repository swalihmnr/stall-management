import { Router, Response, NextFunction } from 'express';
import { authenticateAdminSession } from '../../middleware/adminAuth.js';
import { AuthenticatedRequest } from '../../middleware/auth.js';
import { requirePermission, requireSuperAdmin } from '../../middleware/rbac.js';
import {
  getAdminDashboardSummary,
  getRegistrationTrends,
  getSubscriptionTrends,
} from '../../services/adminDashboardService.js';
import { cacheService } from '../../services/cacheService.js';

const router = Router();
router.use(authenticateAdminSession);

router.get(
  '/summary',
  requirePermission('dashboard:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const range = String(req.query.dateRange || '30d');
      const data = await getAdminDashboardSummary(range);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/registration-trends',
  requirePermission('dashboard:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const range = String(req.query.dateRange || '30d');
      const data = await getRegistrationTrends(range);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/subscription-trends',
  requirePermission('dashboard:read'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const range = String(req.query.dateRange || '30d');
      const data = await getSubscriptionTrends(range);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/cache-stats',
  requireSuperAdmin,
  (_req: AuthenticatedRequest, res: Response) => {
    res.json({ stats: cacheService.getStats() });
  }
);

export default router;

