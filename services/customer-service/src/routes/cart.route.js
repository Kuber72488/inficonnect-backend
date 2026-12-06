import { Router } from 'express';
import { addToCart, removeFromCart, updateCartItem, getCart } from '../controllers/cart.controller.js';

const router = Router();

router.post('/add', addToCart);
router.delete('/remove', removeFromCart);
router.put('/update', updateCartItem);
router.get('/get', getCart);

export default router;