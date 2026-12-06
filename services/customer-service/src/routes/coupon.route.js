import { Router } from 'express';
import {
  createCoupon,
  getAllCoupons,
  getCouponById,
  updateCoupon,
  deleteCoupon,
  validateCoupon,
  getPublicCoupons,
} from '../controllers/coupon.controller.js';
import { authenticate } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// Public Storefront Routes (No Authorization Token Required)
router.get('/getPublic', getPublicCoupons);
router.post('/validate', validateCoupon);

// Authenticated Brand Coupon Management Routes
router.post('/create', authenticate, createCoupon);
router.get('/getAll', authenticate, getAllCoupons);
router.get('/getById', authenticate, getCouponById);
router.put('/update', authenticate, updateCoupon);
router.delete('/delete', authenticate, deleteCoupon);

export default router;
