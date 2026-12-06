import { Router } from 'express';
import { authenticate, authorize,requirePermission } from '../../../../shared/middlewares/authenticate.js';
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
} from '../controllers/managerRoles.controller.js';

const router = Router();

// ── ROLES CRUD — only admin access ───────────────────────────────────────
// GET    /api/manager/roles/getAll?page=1&limit=10&search=&isActive=
router.get('/getAll', authenticate, requirePermission('Roles', 'canRead'), getAllRoles);

// GET    /api/manager/roles/getById?id=
router.get('/getById', authenticate, requirePermission('Roles', 'canRead'), getRoleById);

// POST   /api/manager/roles/create
// Body:  { name, type: 'staff', description? }
// Note:  Admin sirf 'staff' type role bana sakta hai
router.post('/create', authenticate, requirePermission('Roles', 'canWrite'), createRole);

// PUT    /api/manager/roles/update?id=
// Body:  { name?, description?, isActive? }
router.put('/update', authenticate, requirePermission('Roles', 'canUpdate'), updateRole);

// DELETE /api/manager/roles/delete?id=
router.delete('/delete', authenticate, requirePermission('Roles', 'canDelete'), deleteRole);

// ── PERMISSIONS ───────────────────────────────────────────────────────────
// GET    /api/manager/roles/permissions/getByRole?id={roleId}
router.get('/permissions/getByRole', authenticate, requirePermission('Roles', 'canRead'), getRolePermissions);

// POST   /api/manager/roles/permissions/upsert
// Body:  { roleId, moduleId, canRead, canWrite, canUpdate, canDelete }
//  ya:   [{ roleId, moduleId, ... }, ...]
router.post('/permissions/upsert', authenticate, requirePermission('Roles', 'canWrite'), upsertPermission);

// POST   /api/manager/roles/permissions/remove
// Body:  { roleId, moduleId }
router.post('/permissions/remove', authenticate, requirePermission('Roles', 'canWrite'), removePermission);

// ── AVAILABLE MODULES (dropdown ke liye) ──────────────────────────────────
// GET    /api/manager/roles/modules/available
router.get('/modules/available', authenticate, getAvailableModules);

export default router;