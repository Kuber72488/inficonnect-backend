import { BillingTransactionService } from '../services/billingTransaction.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// GET /billing/transactions?brandId=&status=&category=&search=&page=&limit=
export const listTransactions = async (req, res) => {
    try {
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const { status, category, search, page, limit } = req.query;
        const result = await BillingTransactionService.listTransactions(brandId, { status, category, search, page, limit });
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /billing/stats?brandId=
export const getStats = async (req, res) => {
    try {
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await BillingTransactionService.getStats(brandId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /billing/spend-by-channel?brandId=
export const getSpendByChannel = async (req, res) => {
    try {
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await BillingTransactionService.getSpendByChannel(brandId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /billing/transactions
// Manual entry for ENS (WhatsApp/RCS/Email/NEFT/UPI and other channels without webhook integration yet)
// Body: { brandId, category, direction, description, amount, currency?, status?, method? }
export const createTransaction = async (req, res) => {
    try {
        const { brandId, category, direction, description, amount, currency, status, method } = req.body;
        const userId = req.user?.userId;

        const result = await BillingTransactionService.createTransaction({
            brandId, category, direction, description, amount, currency, status, method, userId,
        });
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /billing/transactions/:id/invoice?brandId=
// Streams a PDF receipt for download.
export const downloadInvoice = async (req, res) => {
    try {
        const { id } = req.params;
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await BillingTransactionService.generateInvoicePdf(id, brandId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
        return res.send(result.data);
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};