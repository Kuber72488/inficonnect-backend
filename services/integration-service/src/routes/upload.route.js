import { Router } from 'express';
import multer from 'multer';
import { handleUpload } from '../controllers/upload.controller.js';
import { authenticate } from '../../../../shared/middlewares/authenticate.js';

const upload = multer({ storage: multer.memoryStorage() });
const router = Router();

// Reusable upload endpoint supporting any field name ('file', 'image', 'banner', etc.)
// router.post('/', authenticate, upload.any(), handleUpload);
router.post('/', authenticate, upload.single("file"), handleUpload);

export default router;
