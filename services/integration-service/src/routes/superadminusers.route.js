import { Router } from 'express';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    createAdmin,
    getAllAdmins,
    getAdminById,
    updateAdmin,
    deleteAdmin,
    assignRole,
    revokeRole,
} from '../controllers/superadminusers.controller.js';

const router = Router();

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN USERS CRUD
// ⚠️ Pehle yeh sab routes static authorize('super_admin') tha — isliye super_admin
// chahe kisi admin ko 'Admin' module ki full permission de de, wo admin phir bhi
// 403 (forbidden) paata tha kyunki authorize() Permission table check hi nahi karta.
// ✅ Ab dynamic 'Admin' module permission ke hisab se chalega — super_admin ko
// requirePermission() automatically full access deta hai (built-in bypass),
// aur jis admin ko explicitly 'Admin' module ki permission di gayi ho, wo bhi
// inhe call kar sakega.
// ─────────────────────────────────────────────────────────────────────────────

// POST   /api/integrations/admin-users/create
// Body:  { name, email, password, roleId? }
router.post('/create', authenticate, requirePermission('Admin', 'canWrite'), createAdmin);

// GET    /api/integrations/admin-users/getAll?page=1&limit=10&search=&isActive=
router.get('/getAll', authenticate, requirePermission('Admin', 'canRead'), getAllAdmins);

// GET    /api/integrations/admin-users/getById?id=
router.get('/getById', authenticate, requirePermission('Admin', 'canRead'), getAdminById);

// PUT    /api/integrations/admin-users/update?id=
// Body:  { name?, isActive? }
router.put('/update', authenticate, requirePermission('Admin', 'canUpdate'), updateAdmin);

// DELETE /api/integrations/admin-users/delete?id=
router.delete('/delete', authenticate, requirePermission('Admin', 'canDelete'), deleteAdmin);

// ─────────────────────────────────────────────────────────────────────────────
// ROLE ASSIGNMENT — admin (with 'Admin' module access) apne fellow admins ko
// role assign/revoke kar sakta hai
// ─────────────────────────────────────────────────────────────────────────────

// POST   /api/integrations/admin-users/assign-role
// Body:  { adminId, roleId }
router.post('/assign-role', authenticate, requirePermission('Admin', 'canUpdate'), assignRole);

// POST   /api/integrations/admin-users/revoke-role
// Body:  { adminId, roleId }
router.post('/revoke-role', authenticate, requirePermission('Admin', 'canUpdate'), revokeRole);

export default router;
// import { Router } from 'express';
// import { authenticate, authorize,requirePermission } from '../../../../shared/middlewares/authenticate.js';
// import {
//     createAdmin,
//     getAllAdmins,
//     getAdminById,
//     updateAdmin,
//     deleteAdmin,
//     assignRole,
//     revokeRole,
// } from '../controllers/superadminusers.controller.js';

// const router = Router();

// // ─────────────────────────────────────────────────────────────────────────────
// // ADMIN USERS CRUD — sirf super_admin access
// // Super admin apne liye admin users create/manage karta hai
// // ─────────────────────────────────────────────────────────────────────────────

// // POST   /api/integrations/admin-users/create
// // Body:  { name, email, password, roleId? }
// router.post('/create', authenticate, requirePermission('Admin','canWrite'), createAdmin);

// // GET    /api/integrations/admin-users/getAll?page=1&limit=10&search=&isActive=
// router.get('/getAll', authenticate, requirePermission('Admin', 'canRead'), getAllAdmins);

// // GET    /api/integrations/admin-users/getById?id=
// router.get('/getById', authenticate, requirePermission('Admin','canRead'), getAdminById);

// // PUT    /api/integrations/admin-users/update?id=
// // Body:  { name?, isActive? }
// router.put('/update', authenticate, requirePermission('Admin','canUpdate'), updateAdmin);

// // DELETE /api/integrations/admin-users/delete?id=
// router.delete('/delete', authenticate, requirePermission('Admin','canDelete'), deleteAdmin);

// // ─────────────────────────────────────────────────────────────────────────────
// // ROLE ASSIGNMENT — superadmin apne admins ko role assign/revoke karta hai
// // ─────────────────────────────────────────────────────────────────────────────

// // POST   /api/integrations/admin-users/assign-role
// // Body:  { adminId, roleId }
// router.post('/assign-role', authenticate, requirePermission('Admin','canWrite'), assignRole);

// // POST   /api/integrations/admin-users/revoke-role
// // Body:  { adminId, roleId }
// router.post('/revoke-role', authenticate, requirePermission('Admin','canWrite'), revokeRole);

// export default router;