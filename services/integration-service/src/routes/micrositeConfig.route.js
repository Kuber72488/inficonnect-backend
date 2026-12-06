import { Router } from 'express';
import { authenticate } from '../../../../shared/middlewares/authenticate.js';
import {
  getMicrositeConfig,
  saveOrUpdateMicrositeConfig,
  getPublicMicrositeConfig,
  deleteMicrositeConfig,
} from '../controllers/micrositeConfig.controller.js';

const router = Router();

// Public route for microsite frontend (no token required, or optional)
router.get('/public/:brandId', getPublicMicrositeConfig);

// Authenticated brand routes
router.get('/get', authenticate, getMicrositeConfig);
router.post('/create', authenticate, saveOrUpdateMicrositeConfig);
router.put('/update', authenticate, saveOrUpdateMicrositeConfig);
router.delete('/delete', authenticate, deleteMicrositeConfig);

export default router;
