import { Router } from 'express';
import {
    listTransactions,
    getStats,
    getSpendByChannel,
    createTransaction,
    downloadInvoice,
} from '../controllers/billingTransaction.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

router.get('/billing/transactions', authenticate, authorize('super_admin', 'ens'), listTransactions);
router.get('/billing/stats', authenticate, authorize('super_admin', 'ens'), getStats);
router.get('/billing/spend-by-channel', authenticate, authorize('super_admin', 'ens'), getSpendByChannel);
router.get('/billing/transactions/:id/invoice', authenticate, authorize('super_admin', 'ens'), downloadInvoice);

// Manual entry — ENS only (records WhatsApp/RCS/Email/NEFT/UPI bills until
// those channels get real metering/webhook integration)
router.post('/billing/transactions', authenticate, authorize('ens'), createTransaction);

export default router;