import { Router } from 'express';
import { get, create, update, remove } from '../controllers/ensMailSetting.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// ⚠️ This API is only accessible to users with the userType "ens" (platform-level Gmail/SMTP settings).
router.get('/mail-settings/get', authenticate, authorize('ens'), get);
router.post('/mail-settings/create', authenticate, authorize('ens'), create);
router.put('/mail-settings/update', authenticate, authorize('ens'), update);
router.delete('/mail-settings/delete', authenticate, authorize('ens'), remove);

export default router;