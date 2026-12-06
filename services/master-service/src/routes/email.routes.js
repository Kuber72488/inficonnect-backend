import { Router } from 'express';
import { getAllTemplates,getTemplateById, createTemplate, updateTemplate, sendManual } from '../controllers/email.controller.js';
import { authenticate,authorize, requirePermission } from '../../../../shared/middlewares/authenticate.js';

const router = Router();
const MODULE = 'EmailTemplates'; // RBAC module — Roles/Permissions screen se assign karna hoga

router.get('/email-templates/get', authenticate, authorize('ens'), getAllTemplates);
router.get('/email-templates/getById', authenticate, authorize('ens'), getTemplateById);
router.post('/email-templates/create', authenticate, authorize('ens'), createTemplate);
router.put('/email-templates/update', authenticate, authorize('ens'), updateTemplate);
router.post('/email/send-manual', authenticate, authorize('ens'), sendManual);

export default router;