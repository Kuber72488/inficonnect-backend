import { Router } from 'express';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';
import { create, getAll, getById, update, deleted, updateByEns } from '../controllers/form.controller.js';

const router = Router();
router.post('/create', create);

router.get('/getAll', authenticate, authorize('ens'), getAll);
router.get('/getById', authenticate, authorize('ens'), getById);
router.put('/update', authenticate, authorize('ens'), update);
router.delete('/delete', authenticate, authorize('ens'), deleted);
router.put('/master-update', authenticate, authorize('ens'), updateByEns);

export default router;