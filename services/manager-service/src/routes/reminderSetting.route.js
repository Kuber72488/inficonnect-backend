import { Router } from 'express';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    setGlobalSetting, setCatalogueOverride, getMySettings,
    toggleSetting, deleteOverride,
} from '../controllers/reminderSetting.controller.js';

const router = Router();

router.post('/settings/global', authenticate, requirePermission('Appointments', 'canWrite'), setGlobalSetting);
router.post('/settings/override', authenticate, requirePermission('Appointments', 'canWrite'), setCatalogueOverride);
router.get('/settings/getAll', authenticate, requirePermission('Appointments', 'canRead'), getMySettings);
router.put('/settings/toggle', authenticate, requirePermission('Appointments', 'canUpdate'), toggleSetting);
router.delete('/settings/override', authenticate, requirePermission('Appointments', 'canDelete'), deleteOverride);

export default router;