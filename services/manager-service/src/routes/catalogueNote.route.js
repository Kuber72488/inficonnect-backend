import { Router } from 'express';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    createNote,
    getAllNotes,
    getNoteById,
    updateNote,
    deleteNote,
    getNoteConfiguration,
    updateNoteConfiguration,
} from '../controllers/catalogueNote.controller.js';

const router = Router();

// Middleware to restrict access to super_admin and ens only
const requireSuperAdminOrEns = (req, res, next) => {
    const userType = req.user?.userType;
    if (userType === 'super_admin' || userType === 'ens') {
        return next();
    }
    return res.status(403).json({
        statusCode: 403,
        message: 'Access denied: Only super_admin or ens can perform this action',
        success: false
    });
};

// POST   /api/manager/catalogue-notes/create
// Body:  { title, content, isDefault? }
router.post('/create', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canWrite'), createNote);

// GET    /api/manager/catalogue-notes/getAll
router.get('/getAll', authenticate, requirePermission('Catalogue', 'canRead'), getAllNotes);

// GET    /api/manager/catalogue-notes/getById?id=
router.get('/getById', authenticate, requirePermission('Catalogue', 'canRead'), getNoteById);

// PUT    /api/manager/catalogue-notes/update?id=
// Body:  { title?, content?, isDefault? }
router.put('/update', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canUpdate'), updateNote);

// DELETE /api/manager/catalogue-notes/delete?id=
router.delete('/delete', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canDelete'), deleteNote);

// ── NOTE CONFIGURATION ───────────────────────────────────────────────────
// GET    /api/manager/catalogue-notes/configuration
router.get('/getConfiguration', authenticate, requirePermission('Catalogue', 'canRead'), getNoteConfiguration);

// PUT    /api/manager/catalogue-notes/configuration
// Body:  { isNoteEditable: true/false }
router.put('/updateConfiguration', authenticate, requireSuperAdminOrEns, requirePermission('Catalogue', 'canUpdate'), updateNoteConfiguration);

export default router;
