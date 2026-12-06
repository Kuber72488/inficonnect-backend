import { Router } from 'express';
import { get, create, update } from '../controllers/settings.contoller.js'
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

router.get('/settings/get', authenticate, requirePermission('Appearance', 'canRead'), get);
router.post('/settings/create', authenticate, requirePermission('Appearance', 'canWrite'), create);
router.put('/settings/update', authenticate, requirePermission('Appearance', 'canUpdate'), update);

export default router;