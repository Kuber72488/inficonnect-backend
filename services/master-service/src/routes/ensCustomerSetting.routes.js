import { Router } from 'express';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';
import {
    upsertCustomerSetting,
    getCustomerSettings,
} from '../controllers/ensCustomerSetting.controller.js';

const router = Router();

// ── POST API: Only used by ENS ─────────────────────────────────────────────
router.post('/customer-settings/upsert', authenticate, authorize('ens'), upsertCustomerSetting);

// ── GET API: Public (NO AUTH) ──────────────────────────────────────────────
router.get('/customer-settings', getCustomerSettings);


export default router;
