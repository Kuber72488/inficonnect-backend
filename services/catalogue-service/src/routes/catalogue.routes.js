import { Router } from 'express';
import { getAllItems, getItemById, createItem, updateItem, deleteItem } from '../controllers/catalogue.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

router.get('/',    authenticate, getAllItems);
router.get('/id',  authenticate, getItemById);
router.post('/',   authenticate, authorize('admin', 'super_admin', 'manager'), createItem);
router.put('/',    authenticate, authorize('admin', 'super_admin', 'manager'), updateItem);
router.delete('/', authenticate, authorize('admin', 'super_admin'), deleteItem);

export default router;
