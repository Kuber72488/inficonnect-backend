import { PlanService } from '../services/plan.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// GET all plans — returns all plan types (standard + custom) for all brands
// ?brandId= optional filter (plan owner) is still supported
export const getAll = async (req, res) => {
    try {
        const data = await PlanService.getAll(req.query.brandId || null);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET all plans for landing page
export const getAllforLanding = async (req, res) => {
    try {
        const data = await PlanService.getAllforlanding();
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET plans available for a specific brand (public + private-for-them)
export const getAvailableForBrand = async (req, res) => {
    try {
        const targetBrandId = req.query.brandId || req.user?.userId;
        if (!targetBrandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const data = await PlanService.getAvailableForBrand(targetBrandId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET single plan by id
export const getById = async (req, res) => {
    try {
        // ✅ Use ONLY user's brandId from JWT, not from query (security)
        const brandId = req.user?.userId;
        const { id, forBrandId } = req.query;
        if (!brandId || !id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        // Validate ID is a valid number
        if (isNaN(Number(id)) || Number(id) <= 0) {
            return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, 'Plan not found'));
        }

        const data = await PlanService.getById(id, brandId, forBrandId);
        if (!data) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST create plan
export const create = async (req, res) => {
    try {
        const brandId = req.user?.userId;
        const parentId = req.user?.parentId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await PlanService.create(brandId, parentId, req.body, req.user?.userId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// PUT update plan
export const update = async (req, res) => {
    try {
        const brandId = req.user?.userId;
        const { id } = req.query;
        if (!brandId || !id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        // Validate ID is a valid number
        if (isNaN(Number(id)) || Number(id) <= 0) {
            return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, 'Plan not found'));
        }

        const result = await PlanService.update(id, brandId, req.body, req.user?.userId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// DELETE plan
export const remove = async (req, res) => {
    try {
        const brandId = req.user?.userId;
        const { id } = req.query;
        if (!brandId || !id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        // Validate ID is a valid number
        if (isNaN(Number(id)) || Number(id) <= 0) {
            return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, 'Plan not found'));
        }

        const result = await PlanService.remove(id, brandId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};