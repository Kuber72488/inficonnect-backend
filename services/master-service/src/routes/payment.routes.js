import { Router } from 'express';
import { createOrder, verifyPayment, getOrders, getOrderById } from '../controllers/payment.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// Super admin buys a plan → Razorpay order create
router.post('/payment/create-order', authenticate, authorize('super_admin'), createOrder);

// Frontend sends payment callback → verify signature
router.post('/payment/verify', authenticate, authorize('super_admin'), verifyPayment);

// View order history
router.get('/payment/orders', authenticate, authorize('super_admin', 'ens'), getOrders);
router.get('/payment/orders', authenticate, authorize('super_admin', 'ens'), getOrderById);

export default router;