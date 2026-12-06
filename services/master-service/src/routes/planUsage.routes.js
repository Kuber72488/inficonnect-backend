import { Router } from 'express';
import {
    activatePlan,
    deactivatePlan,
    getUsage,
    checkStore,
    consumeStore,
    releaseStore,
    checkCatalogue,
    consumeCatalogue,
    releaseCatalogue,
    checkMicrositeUsage,
    trackMicrositeUsage,
    getMicrositeBreakdown,
    getMicrositeLogs,
} from '../controllers/planUsage.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// Activate a plan directly — no Razorpay required. ens = admin activates
// on behalf of a brand (brandId in body); super_admin = brand self-activates.
router.post('/plan-usage/activate', authenticate, authorize('ens', 'super_admin'), activatePlan);

// Deactivate a brand's current plan — same actor rules as activate.
router.post('/plan-usage/deactivate', authenticate, authorize('ens', 'super_admin'), deactivatePlan);

// Usage snapshot for the logged-in brand (or ?brandId= for ens)
router.get('/plan-usage/get', authenticate, authorize('super_admin', 'ens'), getUsage);

router.get('/plan-usage/store/check', checkStore);
router.post('/plan-usage/store/consume', consumeStore);
router.post('/plan-usage/store/release', releaseStore);

// Catalogue creation limit — "Usage Limit" ab isi ko govern karta hai.
router.get('/plan-usage/catalogue/check', checkCatalogue);
router.post('/plan-usage/catalogue/consume', consumeCatalogue);
router.post('/plan-usage/catalogue/release', releaseCatalogue);

router.get('/plan-usage/microsite/check', checkMicrositeUsage);
router.post('/plan-usage/microsite/track', trackMicrositeUsage);

router.get('/plan-usage/microsite/breakdown', authenticate, authorize('super_admin', 'ens'), getMicrositeBreakdown);
router.get('/plan-usage/microsite/logs', authenticate, authorize('super_admin', 'ens'), getMicrositeLogs);

export default router;