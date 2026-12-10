import { Router, Request, Response, NextFunction } from 'express';
import { listActivePlans } from '../../services/planService.js';

const router = Router();

/**
 * Public unauthenticated endpoint so Free users can browse available plans offline/online without login.
 */
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const plans = await listActivePlans();
    res.json({ plans });
  } catch (err) {
    next(err);
  }
});

export default router;

