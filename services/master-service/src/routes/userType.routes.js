import { Router } from 'express';
import {
    getAllUserTypes,
    getUserTypeById,
    createUserType,
    updateUserType,
    deleteUserType,
} from '../controllers/userType.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// list/getById viewable by all authenticated users (e.g. for user-create form dropdown)
router.get('/user-types/getAll', authenticate, getAllUserTypes);
router.get('/user-types/getById', authenticate, getUserTypeById);

// create/update/delete only by 'ens' & 'super_admin'
router.post('/user-types/create', authenticate, authorize('ens', 'super_admin'), createUserType);
router.put('/user-types/update', authenticate, authorize('ens', 'super_admin'), updateUserType);
router.delete('/user-types/delete', authenticate, authorize('ens', 'super_admin'), deleteUserType);

export default router;