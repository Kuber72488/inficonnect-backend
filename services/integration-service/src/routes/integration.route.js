import express from 'express';
import multer from 'multer';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
  createIntegration, getAllIntegrations, getIntegrationById,
  updateIntegration, deleteIntegration, productSyncShopifyToDb, syncCustomers, syncOrders,
  getProducts, searchProducts, getProductDetails, getProductDetailsByVariantId, addProducts, addSingleProduct, updateProduct,
  updateAutoSyncSettings, getSyncStatus, getBrandIntegrations, getShopifyInstallUrl, shopifyOAuthCallback
} from '../controllers/integration.controller.js';
import { productImageUpload } from '../config/multer.js';

const upload = multer({ storage: multer.memoryStorage() });
const router = express.Router();

router.post('/shopify/oauth/init', authenticate, requirePermission('Integrations', 'canWrite'), getShopifyInstallUrl);
router.get('/shopify/oauth/callback', shopifyOAuthCallback); // public — Shopify redirects the merchant's browser here directly
router.post('/create', authenticate, requirePermission('Integrations', 'canWrite'), createIntegration);
router.get('/', authenticate, requirePermission('Integrations', 'canRead'), getAllIntegrations);
router.get('/brand/allIntegration', authenticate, requirePermission('Integrations', 'canRead'), getBrandIntegrations);
router.get('/products', authenticate, requirePermission('Products', 'canRead'), getProducts);
router.get('/products/search', authenticate, requirePermission('Products', 'canRead'), searchProducts);
router.post('/products/add', authenticate, requirePermission('Products', 'canWrite'), addProducts);
router.post('/products/add-single', authenticate, requirePermission('Products', 'canWrite'), upload.any(), addSingleProduct);
router.get('/products/variant/:variantId', getProductDetailsByVariantId); // public api
router.get('/products/:id', getProductDetails); // public api
router.put('/products/update/:productId', authenticate, requirePermission('Products', 'canUpdate'), upload.any(), updateProduct);
router.post('/product-sync', authenticate, requirePermission('Products', 'canWrite'), productSyncShopifyToDb);
router.post('/shopify/sync-customers', authenticate, requirePermission('Integrations', 'canWrite'), syncCustomers);
router.post('/shopify/sync-orders', authenticate, requirePermission('Integrations', 'canWrite'), syncOrders);

// Auto-sync — uses brandId from JWT token, no integration ID needed
router.put('/auto-sync', authenticate, requirePermission('Integrations', 'canUpdate'), updateAutoSyncSettings);
router.get('/auto-sync/status', authenticate, requirePermission('Integrations', 'canRead'), getSyncStatus);

router.get('/:id', authenticate, requirePermission('Integrations', 'canRead'), getIntegrationById);
router.put('/update/:id', authenticate, requirePermission('Integrations', 'canUpdate'), updateIntegration);
router.delete('/delete:id', authenticate, requirePermission('Integrations', 'canDelete'), deleteIntegration);

export default router;