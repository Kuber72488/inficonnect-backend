import { Router } from 'express';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';
import {
    getAllRoles,
    getRoleById,
    createRole,
    updateRole,
    deleteRole,
    getRolePermissions,
    upsertPermission,
    removePermission,
    getAvailableModules,
} from '../controllers/roles.controller.js';

const router = Router();

// ── ROLES CRUD ─────────────────────────────────────────────────────────────
// GET    /api/integrations/roles/getAll?page=1&limit=10&search=&isActive=
router.get('/getAll', authenticate, authorize('super_admin'), getAllRoles);

// GET    /api/integrations/roles/getById?id=
router.get('/getById', authenticate, authorize('super_admin'), getRoleById);

// POST   /api/integrations/roles/create
router.post('/create', authenticate, authorize('super_admin'), createRole);

// PUT    /api/integrations/roles/update?id=
// Body:  { name?, description?, isActive? }
router.put('/update', authenticate, authorize('super_admin'), updateRole);

// DELETE /api/integrations/roles/delete?id=
router.delete('/delete', authenticate, authorize('super_admin'), deleteRole);

// ── PERMISSIONS ────────────────────────────────────────────────────────────
// GET    /api/integrations/roles/permissions/getByRole?id={roleId}
router.get('/permissions/getByRole', authenticate, authorize('super_admin'), getRolePermissions);

// POST   /api/integrations/roles/permissions/upsert
// Body:  { roleId, moduleId, canRead, canWrite, canUpdate, canDelete }
//  ya:   [{ roleId, moduleId, ... }, ...]  —
router.post('/permissions/upsert', authenticate, authorize('super_admin'), upsertPermission);

// POST   /api/integrations/roles/permissions/remove
// Body:  { roleId, moduleId }
router.post('/permissions/remove', authenticate, authorize('super_admin'), removePermission);

// ── AVAILABLE MODULES (dropdown ke liye) ───────────────────────────────────
// GET    /api/integrations/roles/modules/available
router.get('/modules/available', authenticate, authorize('super_admin'), getAvailableModules);

export default router;