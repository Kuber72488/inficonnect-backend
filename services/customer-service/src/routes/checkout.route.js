import { Router } from 'express';
import { checkout, buyNow } from '../controllers/checkout.controller.js';

const router = Router();

router.post('/', checkout);
// Buy Now with COD — cart ke bina, ek variant se seedha order
router.post('/buyNow', buyNow);

export default router;