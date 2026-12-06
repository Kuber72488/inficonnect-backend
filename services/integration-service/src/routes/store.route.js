import { Router } from 'express';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
  createStore, updateStore, getStoreById, getStoresByBrandIdAll,
  getStoresByBrandId, deleteStore, deleteStores,
  assignManager, updateManager, deleteManager, getManagerDetails, listManagers, getStoreAssignments,
  assignStaff, updateStaff, deleteStaff, getStaffDetails, listStaff,
  assignUserToStore, unassignUserFromStore, getStoreUsers,
  getAutocompleteSuggestions, geocodeLocation, reverseGeocodeLocation
} from '../controllers/store.controller.js';
import {
  assignProducts, unassignProducts, listProductsByStore, updateMappingStatus
} from '../controllers/storeProduct.controller.js';

import multer from 'multer';
const upload = multer({ storage: multer.memoryStorage() });

const router = Router();

router.post('/create', authenticate, requirePermission('Stores', 'canWrite'), upload.single('storeBanner'), createStore);
router.put('/update/:storeId', authenticate, requirePermission('Stores', 'canUpdate'), upload.single('storeBanner'), updateStore);

// Location helpers for the store form (OLA Maps) — frontend should use these
// instead of calling any map provider (Photon/OSM etc.) directly
router.get('/location/autocomplete', authenticate, requirePermission('Stores', 'canRead'), getAutocompleteSuggestions);
router.get('/location/geocode', authenticate, requirePermission('Stores', 'canRead'), geocodeLocation);
router.get('/location/reverse-geocode', authenticate, requirePermission('Stores', 'canRead'), reverseGeocodeLocation);

router.post('/products/assign', authenticate, requirePermission('Stores', 'canWrite'), assignProducts);
router.post('/products/unassign', authenticate, requirePermission('Stores', 'canDelete'), unassignProducts);
router.put('/products/status', authenticate, requirePermission('Stores', 'canUpdate'), updateMappingStatus);
router.get('/:storeId/products', authenticate, requirePermission('Stores', 'canRead'), listProductsByStore);

router.post('/managers/assign', authenticate, requirePermission('Stores', 'canWrite'), assignManager);
router.put('/managers/update', authenticate, requirePermission('Stores', 'canUpdate'), updateManager);
router.post('/managers/delete', authenticate, requirePermission('Stores', 'canDelete'), deleteManager);
router.get('/managers/list', authenticate, requirePermission('Stores', 'canRead'), listManagers);
router.get('/:storeId/assignments', authenticate, requirePermission('Stores', 'canRead'), getStoreAssignments);

router.post('/staff/assign', authenticate, requirePermission('Staff', 'canWrite'), assignStaff);
router.put('/staff/update', authenticate, requirePermission('Staff', 'canUpdate'), updateStaff);
router.post('/staff/delete', authenticate, requirePermission('Staff', 'canDelete'), deleteStaff);
router.get('/staff/list', authenticate, requirePermission('Staff', 'canRead'), listStaff);
router.post('/users/assign', authenticate, requirePermission('Stores', 'canWrite'), assignUserToStore);
router.post('/users/unassign', authenticate, requirePermission('Stores', 'canDelete'), unassignUserFromStore);
router.get('/:storeId/users', authenticate, requirePermission('Stores', 'canRead'), getStoreUsers);

// Parameterized routes — last mein
router.get('/:storeId', authenticate, requirePermission('Stores', 'canRead'), getStoreById);
router.get('/:storeId/manager', authenticate, requirePermission('Stores', 'canRead'), getManagerDetails);
router.get('/:storeId/staff', authenticate, requirePermission('Stores', 'canRead'), getStaffDetails);

router.post('/brandId-all', authenticate, requirePermission('Stores', 'canRead'), getStoresByBrandIdAll);
router.post('/brandId-paginated', authenticate, requirePermission('Stores', 'canRead'), getStoresByBrandId);
router.delete('/:storeId', authenticate, requirePermission('Stores', 'canDelete'), deleteStore);
router.post('/delete-multiple', authenticate, requirePermission('Stores', 'canDelete'), deleteStores);

export default router;