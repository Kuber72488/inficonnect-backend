import { Router } from 'express';
import { getAll, getById, create, update, remove, getAllforLanding, getAvailableForBrand } from '../controllers/plan.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

router.get('/plans/get', authenticate, authorize('ens'), getAll);
router.get('/plans/getallforlanding', getAllforLanding);
router.get('/plans/available', authenticate, authorize('super_admin', 'ens'), getAvailableForBrand);
router.get('/plans/getById', authenticate, authorize('ens'), getById);
router.post('/plans/create', authenticate, authorize('ens'), create);
router.put('/plans/update', authenticate, authorize('ens'), update);
router.delete('/plans/delete', authenticate, authorize('ens'), remove);

export default router;