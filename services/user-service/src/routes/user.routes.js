import { Router } from 'express';
import {
    getAllUsers, getUserById, updateUser, deleteUser,
    assignRole, revokeRole, getAvailableModules,
} from '../controllers/user.controller.js';
import {
    authenticate,
    requirePermissionForUserType,
    requirePermissionForTargetUser,
} from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// ─────────────────────────────────────────────────────────────────────────────
// ✅ UNIFIED USERS API — admin, staff, distributor, HR — sabke liye SAME routes.
// Frontend ko kabhi /integrations vs /manager decide nahi karna — sirf
// 'userType' bhejo (query me list/get ke liye, ya target user record khud
// route ke andar lookup ho jata hai update/delete/assign-role ke liye).
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/users/getAll?userType=staff&page=1&limit=10&search=&isActive=
router.get('/getAll', authenticate, requirePermissionForUserType('canRead'), getAllUsers);

// GET /api/users/getById?id=
router.get('/getById', authenticate, requirePermissionForTargetUser('canRead'), getUserById);

// PUT /api/users/update?id=     Body: { name?, isActive? }
router.put('/update', authenticate, requirePermissionForTargetUser('canUpdate'), updateUser);

// DELETE /api/users/delete?id=
router.delete('/delete', authenticate, requirePermissionForTargetUser('canDelete'), deleteUser);

// POST /api/users/assign-role   Body: { userId, roleId }
router.post('/assign-role', authenticate, requirePermissionForTargetUser('canUpdate'), assignRole);

// POST /api/users/revoke-role   Body: { userId, roleId }
router.post('/revoke-role', authenticate, requirePermissionForTargetUser('canUpdate'), revokeRole);

// GET /api/users/modules/available — caller ke khud ke allowed modules (dropdown ke liye)
router.get('/modules/available', authenticate, getAvailableModules);

export default router;
// import { Router } from 'express';
// import { getAllUsers, getUserById, updateUser, deleteUser, assignRole, revokeRole } from '../controllers/user.controller.js';
// import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

// const router = Router();

// router.get('/getAll', authenticate, getAllUsers);
// router.get('/getById', authenticate, getUserById);
// router.put('/update', authenticate, updateUser);
// router.delete('/delete', authenticate, authorize('ens', 'super_admin', 'admin'), deleteUser);
// router.post('/assign-role', authenticate, authorize('ens', 'super_admin'), assignRole);
// router.post('/revoke-role', authenticate, authorize('ens', 'super_admin'), revokeRole);

// export default router;