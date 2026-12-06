import { Router } from 'express';
import { authenticate, authorize, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    createCatalogue,
    getAllCatalogues,
    getCataloguesByStore,
    getCatalogueById,
    updateCatalogue,
    deleteCatalogue,
    addProduct,
    removeProduct,
    shareCatalogue,
    getByToken,
    getProductByBarcode,
} from '../controllers/catalogue.controller.js';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── Multer config — PDF uploads ke liye ────────────────────────────────
const pdfStorage = multer.memoryStorage();

const uploadPdf = multer({
    storage: pdfStorage,
    limits: { fileSize: 20 * 1024 * 1024 }, // max 20MB
    fileFilter: (_req, file, cb) => {
        if (file.mimetype === 'application/pdf') return cb(null, true);
        cb(new Error('Only PDF files are allowed'), false);
    },
});

const router = Router();

// ── CATALOGUE CRUD — sirf staff ───────────────────────────────────────────
// POST   /api/manager/catalogues/create
// Body:  { name, customerId }
router.post('/create', authenticate, requirePermission('Catalogue', 'canWrite'), uploadPdf.single('pdf'), createCatalogue);

// GET    /api/manager/catalogues/getByStore?storeId=&page=1&limit=10&customerId=&isActive=
router.get('/getByStore', authenticate, requirePermission('Catalogue', 'canRead'), getCataloguesByStore);

// GET    /api/manager/catalogues/getAll?page=1&limit=10&customerId=&isActive=
router.get('/getAll', authenticate, requirePermission('Catalogue', 'canRead'), getAllCatalogues);

// GET    /api/manager/catalogues/getById?id=
router.get('/getById', authenticate, requirePermission('Catalogue', 'canRead'), getCatalogueById);

// PUT    /api/manager/catalogues/update?id=
// Body:  { name?, isActive? }
router.put('/update', authenticate, requirePermission('Catalogue', 'canUpdate'), uploadPdf.single('pdf'), updateCatalogue);

// DELETE /api/manager/catalogues/delete?id=
router.delete('/delete', authenticate, requirePermission('Catalogue', 'canDelete'), deleteCatalogue);

// ── PRODUCTS IN CATALOGUE ─────────────────────────────────────────────────
// POST   /api/manager/catalogues/product/add?id={catalogueId}
// Body:  { productId, variantId?, note?, sortOrder? }
router.post('/product/add', authenticate, requirePermission('Catalogue', 'canWrite'), addProduct);

// DELETE /api/manager/catalogues/product/remove?catalogueId=&itemId=
router.delete('/product/remove', authenticate, requirePermission('Catalogue', 'canWrite'), removeProduct);

// POST   /api/manager/catalogues/product/get-by-barcode
// Body:  { barcode }
router.post('/product/get-by-barcode', authenticate, requirePermission('Catalogue', 'canRead'), getProductByBarcode);

// ── SHARE — WhatsApp link generate ────────────────────────────────
// POST   /api/manager/catalogues/share?id={catalogueId}
// Body:  multipart/form-data — pdf field (optional)
// Returns: { shareUrl, shareToken, whatsappUrl, pdfDownloadUrl }
router.post('/share', authenticate, requirePermission('Catalogue', 'canRead'), uploadPdf.single('pdf'), shareCatalogue);

// ── PUBLIC — Microsite ke liye, NO AUTH ──────────────────────────────────
// GET    /api/manager/catalogues/view?token=UUID
router.get('/view', getByToken);

export default router;