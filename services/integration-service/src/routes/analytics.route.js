import { Router } from 'express';
import { authenticate } from '../../../../shared/middlewares/authenticate.js';
import { getDashboardAnalytics, getModuleAnalytics, getCatalogueTrendAnalytics, getStoreAnalytics } from '../controllers/analytics.controller.js';

const router = Router();

// ✅ Permission check yaha route-level pe nahi — kyunki ek hi call multiple
// modules span karti hai. Filtering AnalyticsService ke andar hoti hai:
// jis module ka canRead nahi hai, uska card response me aayega hi nahi.
router.get('/dashboard', authenticate, getDashboardAnalytics);

// Store Analytics — role-based with date filtering
// ?range=today|week|30days|all
router.get('/storeDashboard', authenticate, getStoreAnalytics);

// Catalogue-share → visit funnel, month-wise (?months=6). '/:moduleName'
// se pehle define kiya hai warna Express 'trends' ko moduleName samajh lega.
router.get('/trends', authenticate, getCatalogueTrendAnalytics);

// Single-module KPI (e.g. GET /analytics/stores) — permission check
// AnalyticsService.getModuleKpis() ke andar (403 agar canRead nahi hai)
router.get('/:moduleName', authenticate, getModuleAnalytics);

export default router;