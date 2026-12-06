import { Router } from 'express';
import {
    getAll, getById, create, update, remove,
    pushTemplates, getAllByBrand, getSingleByBrandAndTemplate,
    updateSingleByBrandAndTemplate, unpushTemplate,
    getForBrand,
} from '../controllers/endPdf.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// ⚠️ Master PDF templates created/edited only by "ens" userType (platform-level)
router.get('/pdf/list', authenticate, authorize('ens'), getAll);
router.get('/pdf/:id', authenticate, authorize('ens'), getById);
router.post('/pdf/create', authenticate, authorize('ens'), create);
router.put('/pdf/:id/update', authenticate, authorize('ens'), update);
router.delete('/pdf/:id/delete', authenticate, authorize('ens'), remove);

// ── Push (ens -> brand), independent per-brand copies ──────────────────
// body: { brandId, pdfTemplateIds: [1,2,3] } - push multiple templates to a brand at once
router.post('/pdf/push', authenticate, authorize('ens'), pushTemplates);

// List/get/update/unpush by brandId (+ optional templateId) - ens side
router.get('/pdf/pushes/brand/:brandId', authenticate, authorize('ens'), getAllByBrand);
router.get('/pdf/pushes/brand/:brandId/template/:templateId', authenticate, authorize('ens'), getSingleByBrandAndTemplate);
router.put('/pdf/pushes/brand/:brandId/template/:templateId', authenticate, authorize('ens'), updateSingleByBrandAndTemplate);
router.delete('/pdf/pushes/brand/:brandId/template/:templateId', authenticate, authorize('ens'), unpushTemplate);

// ── Authenticated users - get their brand's PDFs ───
router.get('/pdf/brand/list', authenticate, getForBrand);

export default router;