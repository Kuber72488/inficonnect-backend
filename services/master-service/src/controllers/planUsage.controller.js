import { PlanUsageService } from '../services/planUsage.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// POST /plan-usage/activate
// Two use-cases:
// 1) ENS admin activates plan for a brand (role='ens', must pass brandId in body for target brand)
// 2) Brand activates its own plan (role='super_admin', uses own token)
// Body: { planId, brandId? }
export const activatePlan = async (req, res) => {
    try {
        const isEns = req.user?.userType === 'ens' || req.user?.role === 'ens';
        const { planId } = req.body;

        // For ENS, brandId must be in body (target brand to activate for). For Brand, userId is used as brandId.
        const brandId = isEns ? req.body.brandId : req.user?.userId;
        const parentId = req.user?.parentId;
        const userId = req.user?.userId;

        if (!brandId || !planId) {
            return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
        }

        const result = await PlanUsageService.activatePlan({ planId, brandId, parentId, userId });
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, 'Plan activated successfully', result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /plan-usage/get
// Get current brand's usage snapshot (stores/usage limit vs used)
export const getUsage = async (req, res) => {
    try {
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.getUsage(brandId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /plan-usage/deactivate
// ENS deactivates a brand's current plan (super_admin can deactivate their own plan)
// Body: { brandId? } — required for ENS, resolved automatically for super_admin
export const deactivatePlan = async (req, res) => {
    try {
        const isEns = req.user?.userType === 'ens' || req.user?.role === 'ens';
        const brandId = isEns ? req.body.brandId : req.user?.userId;
        const userId = req.user?.userId;

        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.deactivatePlan(brandId, userId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Plan deactivated successfully', result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /plan-usage/store/check
// Call before creating a store — checks if creation is allowed within plan limits
export const checkStore = async (req, res) => {
    try {
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.canCreateStore(brandId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /plan-usage/store/consume
// Call after creating a store — increments store counter by 1
export const consumeStore = async (req, res) => {
    try {
        const brandId = req.body.brandId || req.user?.userId;
        const userId = req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.consumeStore(brandId, userId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /plan-usage/store/release
// Call when a store is deleted — releases one store slot
export const releaseStore = async (req, res) => {
    try {
        const brandId = req.body.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.releaseStore(brandId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /plan-usage/catalogue/check?brandId=
// Call before creating a catalogue — checks plan "Usage Limit" (now governs catalogue count, not microsite)
export const checkCatalogue = async (req, res) => {
    try {
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.canCreateCatalogue(brandId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /plan-usage/catalogue/consume
// Call after creating a catalogue — increments catalogue counter by 1
export const consumeCatalogue = async (req, res) => {
    try {
        const brandId = req.body.brandId || req.user?.userId;
        const userId = req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.consumeCatalogue(brandId, userId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /plan-usage/catalogue/release
// Call when a catalogue is deleted — releases one catalogue slot
export const releaseCatalogue = async (req, res) => {
    try {
        const brandId = req.body.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.releaseCatalogue(brandId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /plan-usage/microsite/check?brandId=
// Microsite pe click allow hai ya nahi (limit khatam ho gaya to block)
export const checkMicrositeUsage = async (req, res) => {
    try {
        const { brandId } = req.query;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.canUseMicrosite(brandId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /plan-usage/microsite/track
// Call on each microsite click/visit — this is where counting happens
// Body: { brandId, storeId, path? }
// If storeId provided: updates per-store log (MicrositeHit) + counter (StoreUsageCounter) for breakdown
// ip/userAgent/referrer extracted from request — no need for frontend to send them
export const trackMicrositeUsage = async (req, res) => {
    try {
        const { brandId, storeId, path } = req.body;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || req.socket?.remoteAddress;
        const userAgent = req.headers['user-agent'];
        const referrer = req.headers['referer'] || req.headers['referrer'];

        const result = await PlanUsageService.trackMicrositeUsage(brandId, { storeId, ip, userAgent, referrer, path });
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Usage tracked successfully', result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /plan-usage/microsite/breakdown?brandId=
// For brand dashboard — shows which microsite (store) was hit most, ordered by hit count
export const getMicrositeBreakdown = async (req, res) => {
    try {
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanUsageService.getMicrositeBreakdown(brandId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /plan-usage/microsite/logs?brandId=&storeId=&from=&to=&page=&limit=
// Raw hit log (audit trail) — optionally filtered by store and date range, paginated
export const getMicrositeLogs = async (req, res) => {
    try {
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const { storeId, from, to, page, limit } = req.query;
        const result = await PlanUsageService.getMicrositeLogs(brandId, { storeId, from, to, page, limit });
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};