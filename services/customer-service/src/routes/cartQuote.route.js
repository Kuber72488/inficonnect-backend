import { Router } from 'express';
import { calculateCartQuote, getQuoteById } from '../controllers/cartQuote.controller.js';

const router = Router();

// Public calculation endpoint for microsite cart (No Authorization Bearer Token required)
router.post('/calculate', calculateCartQuote);
router.get('/quote/:quoteId', getQuoteById);

export default router;
