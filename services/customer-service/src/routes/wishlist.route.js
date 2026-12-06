import { Router } from 'express';
import { addToWishlist, removeFromWishlist, getWishlist } from '../controllers/wishlist.controller.js';

const router = Router();

router.post('/add', addToWishlist);
router.delete('/remove', removeFromWishlist);
router.get('/get', getWishlist);

export default router;