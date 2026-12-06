import { Router } from 'express';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    upsertBrandSetting, getBrandSetting, deleteBrandSetting,
} from '../controllers/brandSetting.controller.js';
import multer from 'multer';
const upload = multer({ storage: multer.memoryStorage() });

const router = Router();

router.post(
    '/upsert',
    upload.fields([
        { name: 'logo', maxCount: 1 },
        { name: 'pdfFrontPage', maxCount: 1 },
    ]),
    upsertBrandSetting
);
router.get('/:brandId', authenticate, requirePermission('Appearance', 'canRead'), getBrandSetting);
router.delete('/:brandId', authenticate, requirePermission('Appearance', 'canDelete'), deleteBrandSetting);

export default router;