import { Router } from 'express';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
  // Super Admin
  createCampaign,
  getAllCampaigns,
  getCampaignById,
  updateCampaign,
  deleteCampaign,
  assignStores,
  unassignStores,
  // Store User
  getStoreCampaigns,
  getStoreCampaignById,
  configureCampaign,
  addCustomers,
  removeCustomers,
} from '../controllers/campaign.controller.js';

const router = Router();

// ─────────────────────────────────────────────────────────────────────────────
// SUPER ADMIN APIs (brand-level, create/manage campaigns)
// ─────────────────────────────────────────────────────────────────────────────

// POST   /api/manager/campaigns/addCampaign
router.post('/addCampaign', authenticate, requirePermission('Campaign Studio', 'canWrite'), createCampaign);

// GET    /api/manager/campaigns/getAllCampaigns
router.get('/getAllCampaigns', authenticate, requirePermission('Campaign Studio', 'canRead'), getAllCampaigns);

// GET    /api/manager/campaigns/getCampaignById/:id
router.get('/getCampaignById/:id', authenticate, requirePermission('Campaign Studio', 'canRead'), getCampaignById);

// PUT    /api/manager/campaigns/updateCampaign/:id
router.put('/updateCampaign/:id', authenticate, requirePermission('Campaign Studio', 'canUpdate'), updateCampaign);

// DELETE /api/manager/campaigns/deleteCampaign/:id
router.delete('/deleteCampaign/:id', authenticate, requirePermission('Campaign Studio', 'canDelete'), deleteCampaign);

// POST   /api/manager/campaigns/assignStores/:id
router.post('/assignStores/:id', authenticate, requirePermission('Campaign Studio', 'canUpdate'), assignStores);

// DELETE /api/manager/campaigns/unassignStores/:id   (body: { storeIds: [2, 3, 4] })
router.delete('/unassignStores/:id', authenticate, requirePermission('Campaign Studio', 'canUpdate'), unassignStores);

// ─────────────────────────────────────────────────────────────────────────────
// STORE USER APIs (store-scoped, configure/activate/manage customers)
// ─────────────────────────────────────────────────────────────────────────────

// GET    /api/manager/campaigns/store/getCampaigns
router.get('/store/getCampaigns', authenticate, requirePermission('Campaign Studio', 'canRead'), getStoreCampaigns);

// GET    /api/manager/campaigns/store/getCampaignById/:id
router.get('/store/getCampaignById/:id', authenticate, requirePermission('Campaign Studio', 'canRead'), getStoreCampaignById);

// PUT    /api/manager/campaigns/store/configure/:id
router.put('/store/configure/:id', authenticate, requirePermission('Campaign Studio', 'canUpdate'), configureCampaign);

// POST   /api/manager/campaigns/store/addCustomers/:id
router.post('/store/addCustomers/:id', authenticate, requirePermission('Campaign Studio', 'canUpdate'), addCustomers);

// DELETE /api/manager/campaigns/store/removeCustomers/:id   (body: { customerIds: [...] })
router.delete('/store/removeCustomers/:id', authenticate, requirePermission('Campaign Studio', 'canUpdate'), removeCustomers);

export default router;
