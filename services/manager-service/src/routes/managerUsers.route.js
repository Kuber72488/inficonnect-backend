import { Router } from 'express';
import { authenticate, authorize, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    createStaff,
    getAllStaff,
    getStaffById,
    updateStaff,
    deleteStaff,
    assignRole,
    revokeRole,
    getAvailableModules,
    getAvailableUserTypes,
    getAssignableRoles,
} from '../controllers/managerUsers.controller.js';

const router = Router();

// ── STAFF CRUD — sirf admin access ───────────────────────────────────────
// POST   /api/integrations/admin/staff/create
// Body:  { name, email, password, roleId? }
router.post('/create', authenticate, requirePermission('Staff', 'canWrite'), createStaff);

// GET    /api/integrations/admin/staff/getAll?page=1&limit=10&search=&isActive=
router.get('/getAll', authenticate, requirePermission('Staff', 'canRead'), getAllStaff);

// GET    /api/integrations/admin/staff/getById?id=
router.get('/getById', authenticate, requirePermission('Staff', 'canRead'), getStaffById);

// PUT    /api/integrations/admin/staff/update?id=
// Body:  { name?, isActive? }
router.put('/update', authenticate, requirePermission('Staff', 'canUpdate'), updateStaff);

// DELETE /api/integrations/admin/staff/delete?id=
router.delete('/delete', authenticate, requirePermission('Staff', 'canDelete'), deleteStaff);

// ── ROLE ASSIGNMENT ───────────────────────────────────────────────────────
// POST   /api/integrations/admin/staff/assign-role
// Body:  { staffId, roleId }
router.post('/assign-role', authenticate, requirePermission('Staff', 'canWrite'), assignRole);

// POST   /api/integrations/admin/staff/revoke-role
// Body:  { staffId, roleId }
router.post('/revoke-role', authenticate, requirePermission('Staff', 'canWrite'), revokeRole);

// ── AVAILABLE MODULES (permission assign dropdown ke liye) ────────────────
// GET    /api/integrations/admin/staff/modules/available
router.get('/modules/available', authenticate, getAvailableModules);

// ── AVAILABLE USER TYPES (Add-Staff dropdown + Allowed Hierarchy) ─────────
// GET    /api/manager/staff/user-types/available
// ⚠️ Ye route pehle missing tha — controller/service already ban chuke
// the (getAvailableUserTypes), lekin route register hi nahi hua tha,
// isliye frontend ko 404 milta tha aur wo "aapko permission nahi hai"
// jaisa (galat) message dikhata tha, jabki asal wajah sirf missing route
// thi. Koi extra permission-gate nahi lagaya — service khud hi
// super_admin/ens vs restricted actor ka farak internally handle karta
// hai (getEffectiveAllowedUserTypes se).
router.get('/user-types/available', authenticate, getAvailableUserTypes);

// ── ASSIGNABLE ROLES (Add-Staff single "Role" dropdown) — NAYA ────────────
// GET    /api/manager/staff/roles/available
// Ab "User Type" ka alag step hata diya — sirf ek Role dropdown, jiska
// userType role.type se khud-ba-khud aata hai.
router.get('/roles/available', authenticate, getAssignableRoles);

export default router;