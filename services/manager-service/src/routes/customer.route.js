import { Router } from 'express';
import { authenticate, authorize,requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    createCustomer,
    bulkCreateCustomers,
    getAllCustomers,
    getCustomersByStore,
    getCustomerById,
    updateCustomer,
    deleteCustomer,
} from '../controllers/customer.controller.js';

const router = Router();

// POST   /api/manager/customers/create
// Body:  { storeId (required), name, phone, email?, address?, city?, state?, pincode?, companyName?, vipTier?, goldPurity?, ... }
router.post('/create', authenticate, requirePermission('Customers', 'canWrite'), createCustomer);

// POST   /api/manager/customers/bulk-create
// Body:  { storeId (required), customers: [ { name, phone, email?, address?, city?, state?, pincode?, companyName?, vipTier?, goldPurity? } ] }
router.post('/bulk-create', authenticate, requirePermission('Customers', 'canWrite'), bulkCreateCustomers);

// GET    /api/manager/customers/getByStore?storeId=&page=1&limit=10&search=&isActive=
router.get('/getByStore', authenticate, requirePermission('Customers', 'canRead'), getCustomersByStore);

// GET    /api/manager/customers/getAll?page=1&limit=10&search=&isActive=
router.get('/getAll', authenticate, requirePermission('Customers', 'canRead'), getAllCustomers);

// GET    /api/manager/customers/getById?id=
router.get('/getById', authenticate, requirePermission('Customers', 'canRead'), getCustomerById);

// PUT    /api/manager/customers/update?id=
// Body:  { name?, phone?, email?, address?, isActive? }
router.put('/update', authenticate, requirePermission('Customers', 'canUpdate'), updateCustomer);

// DELETE /api/manager/customers/delete?id=
router.delete('/delete', authenticate, requirePermission('Customers', 'canDelete'), deleteCustomer);

export default router;