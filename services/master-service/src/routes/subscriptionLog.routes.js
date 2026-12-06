import { Router } from 'express';
import { getSubscriptionLogs } from '../controllers/subscriptionLog.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// GET /api/master/subscription-logs
// ENS: can filter by any ?brandId=X
// super_admin: always sees only their own brand's logs (JWT brandId)
// Query params: brandId, action, status, startDate, endDate, page, limit
router.get('/subscription-logs', authenticate, authorize('ens', 'super_admin'), getSubscriptionLogs);

export default router;
