import { Router } from 'express';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    createTheme,
    upsertTheme,
    getAllThemes,
    getThemeById,
    getThemeByBrandId,
    getThemeByCustomerUrl,
    updateTheme,
    deleteTheme,
} from '../controllers/appearanceTheme.controller.js';

const router = Router();

// Public — NO auth/superadmin token. customerUrl (domain) se brand verify hoti hai.
// Storefront/microsite isi se apna theme fetch karega.
router.get('/public', getThemeByCustomerUrl);

// Admin protected — direct brandId se lookup (sirf internal/admin use ke liye, isliye auth required)
router.get('/brand/:brandId', authenticate, requirePermission('Appearance', 'canRead'), getThemeByBrandId);

// Admin protected CRUD
router.post('/', authenticate, requirePermission('Appearance', 'canWrite'), createTheme);
router.post('/upsert', authenticate, requirePermission('Appearance', 'canWrite'), upsertTheme);
router.get('/', authenticate, requirePermission('Appearance', 'canRead'), getAllThemes);
router.get('/:id', authenticate, requirePermission('Appearance', 'canRead'), getThemeById);
router.put('/:id', authenticate, requirePermission('Appearance', 'canUpdate'), updateTheme);
router.delete('/:id', authenticate, requirePermission('Appearance', 'canDelete'), deleteTheme);

export default router;