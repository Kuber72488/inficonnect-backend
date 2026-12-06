import { Router } from 'express';
import { getBrandUsers, getBrandById, update, deleted, getBrandStores, getStoreUsers, getStoreById, getDashboardSummary } from '../controllers/master.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

router.get('/dashboard', authenticate, authorize('ens'), getDashboardSummary);
router.get('/brand-users', authenticate, authorize('ens'), getBrandUsers);
router.get('/brands', authenticate, authorize('ens'), getBrandUsers);
router.get('/brands/getById', authenticate, authorize('ens'), getBrandById);
router.put('/brands/update', authenticate, authorize('ens'), update);
router.delete('/brands/delete', authenticate, authorize('ens'), deleted);
router.get('/brands/:brandId/stores', authenticate, getBrandStores);
router.get('/stores/:storeId/users', authenticate, getStoreUsers);
router.get('/stores/:storeId', authenticate, getStoreById);

export default router;
