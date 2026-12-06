import { Router } from 'express';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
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
    assignStoresToCatalogue,
    unassignStoresFromCatalogue,
} from '../controllers/superAdminCatalogue.controller.js';
import multer from 'multer';

// ── Multer config — PDF uploads ────────────────────────────────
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

// Middleware to restrict access to super_admin and ens only
const requireSuperAdminOrEns = (req, res, next) => {
    const userType = req.user?.userType;
    if (userType === 'super_admin' || userType === 'ens') {
        return next();
    }
    return res.status(403).json({
        statusCode: 403,
        message: 'Only Super Admin and ENS users can access this resource.',
        success: false
    });
};

// ── SUPER ADMIN CATALOGUE CRUD ───────────────────────────────────────────
// POST   /api/manager/super-admin/catalogues/create
// router.post('/create', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canWrite'), uploadPdf.single('pdf'), createCatalogue);
router.post('/create', authenticate, requirePermission('Catalogue', 'canWrite'), uploadPdf.single('pdf'), createCatalogue);

// PUT    /api/manager/super-admin/catalogues/update?id=
router.put('/update', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canUpdate'), uploadPdf.single('pdf'), updateCatalogue);

// DELETE /api/manager/super-admin/catalogues/delete?id=
router.delete('/delete', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canDelete'), deleteCatalogue);

// ── PRODUCTS IN CATALOGUE ─────────────────────────────────────────────────
// POST   /api/manager/super-admin/catalogues/product/add?id={catalogueId}
router.post('/product/add', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canWrite'), addProduct);

// DELETE /api/manager/super-admin/catalogues/product/remove?catalogueId=&itemId=
router.delete('/product/remove', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canWrite'), removeProduct);

// ── SHARE ──────────────────────────────────────────────────────────────────
// POST   /api/manager/super-admin/catalogues/share?id={catalogueId}
// router.post('/share', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canRead'), uploadPdf.single('pdf'), shareCatalogue);

router.post('/share', authenticate, requirePermission('Catalogue', 'canRead'), uploadPdf.single('pdf'), shareCatalogue);

// ── ASSIGN & UNASSIGN STORES ──────────────────────────────────────────────────────────
// POST   /api/manager/super-admin/catalogues/assign-stores
router.post('/assign-stores', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canWrite'), assignStoresToCatalogue);

// POST   /api/manager/super-admin/catalogues/unassign-stores
router.post('/unassign-stores', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canWrite'), unassignStoresFromCatalogue);



export default router;
