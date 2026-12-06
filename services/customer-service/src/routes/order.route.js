import { Router } from 'express';
import {
    getAllOrders, getOrderById,
    getAllOrdersForBrand, getOrderByIdForBrand, updateOrderStatus, deleteOrder,
} from '../controllers/order.controller.js';
import { authenticate } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// Customer-token storefront flow (existing — untouched)
router.get('/getAll', getAllOrders);
router.get('/getById', getOrderById);

// Brand-staff order management (authenticated) — registered after the
// literal /getAll and /getById routes above so those keep matching first.
router.get('/', authenticate, getAllOrdersForBrand);
router.get('/:id', authenticate, getOrderByIdForBrand);
router.put('/:id', authenticate, updateOrderStatus);
router.delete('/:id', authenticate, deleteOrder);

export default router;