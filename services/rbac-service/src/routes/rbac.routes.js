import { Router } from 'express';
import {
  getAllModules, getModuleById, createModule, updateModule, deleteModule,
  getAllRoles, getRoleById, createRole, updateRole, deleteRole,
  upsertPermission, removePermission, getRolePermissions, checkPermission, getMyCreatedRoles,getRolesByBrand
} from '../controllers/rbac.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// Modules — ENS only for create/update/delete, super_admin/admin can also read
router.get('/modules/getAll', authenticate, authorize('ens', 'super_admin', 'admin'), getAllModules);
router.get('/modules/getById', authenticate, authorize('ens', 'super_admin', 'admin'), getModuleById);
router.post('/modules/create', authenticate, authorize('ens'), createModule);
router.put('/modules/update', authenticate, authorize('ens'), updateModule);
router.delete('/modules/delete', authenticate, authorize('ens'), deleteModule);

// Roles — super_admin for their own brand, ENS can view all roles
router.get('/roles/getAll', authenticate, authorize('ens', 'super_admin'), getAllRoles);
router.get('/roles/getById', authenticate, authorize('ens', 'super_admin'), getRoleById);
router.get('/roles/bybrand', authenticate, getRolesByBrand);
router.get('/roles/mine', authenticate, authorize('ens'), getMyCreatedRoles);
router.post('/roles/create', authenticate, authorize('ens', 'super_admin'), (req, res, next) => {
  console.log('req.user:', req.user);
  next();
}, createRole);
// router.post('/roles/create', authenticate, authorize('ens', 'super_admin'), createRole);
router.put('/roles/update', authenticate, authorize('ens', 'super_admin'), updateRole);
router.delete('/roles/delete', authenticate, authorize('ens', 'super_admin'), deleteRole);

// Permissions
router.get('/roles/getRolePermission', authenticate, authorize('ens', 'super_admin'), getRolePermissions);
router.post('/permissions/upsert', authenticate, authorize('ens', 'super_admin'), upsertPermission);
router.post('/permissions/remove', authenticate, authorize('ens', 'super_admin'), removePermission);
router.post('/permissions/check', authenticate, checkPermission); // internal, no guard

export default router;