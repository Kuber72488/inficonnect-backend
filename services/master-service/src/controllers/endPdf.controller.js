import { EnsPdfService } from '../services/ensPdf.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// GET /api/master/pdf/list — get all PDFs owned by ENS
export const getAll = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const result = await EnsPdfService.getAll(ensId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /api/master/pdf/:id
export const getById = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const result = await EnsPdfService.getById(req.params.id, ensId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /api/master/pdf/create
export const create = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const { title } = req.body;
        if (!title || typeof title !== 'string' || !title.trim()) {
            return res.status(statusMaker.badRequest)
                .json(successMessage(statusMaker.badRequest, 'Title is required.'));
        }
        const result = await EnsPdfService.create(ensId, req.body, ensId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// PUT /api/master/pdf/:id/update — edit only (background/text color/size/content), no push
export const update = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const { title } = req.body;
        if (title !== undefined && (typeof title !== 'string' || !title.trim())) {
            return res.status(statusMaker.badRequest)
                .json(successMessage(statusMaker.badRequest, 'Title is required.'));
        }
        const result = await EnsPdfService.update(req.params.id, ensId, req.body, ensId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /api/master/pdf/push — body: { brandId, pdfTemplateIds: [1,2,3,...] }
// Push multiple templates to a brand at once (each template gets an independent copy for that brand)
export const pushTemplates = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const result = await EnsPdfService.pushTemplates(ensId, req.body, ensId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error, result.data));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, result.message || 'PDF templates pushed successfully', result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /api/master/pdf/pushes/brand/:brandId — get all templates pushed to a brand
export const getAllByBrand = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const result = await EnsPdfService.getAllByBrand(ensId, req.params.brandId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /api/master/pdf/pushes/brand/:brandId/template/:templateId
// templateId = push record's own id OR original ensPdfId — both work
export const getSingleByBrandAndTemplate = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const { brandId, templateId } = req.params;
        const result = await EnsPdfService.getSingleByBrandAndTemplate(ensId, brandId, templateId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// PUT /api/master/pdf/pushes/brand/:brandId/template/:templateId
// Edit that specific brand's copy independently (content/background/text color/size)
export const updateSingleByBrandAndTemplate = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const { brandId, templateId } = req.params;
        const result = await EnsPdfService.updateSingleByBrandAndTemplate(ensId, brandId, templateId, req.body, ensId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// DELETE /api/master/pdf/pushes/brand/:brandId/template/:templateId
export const unpushTemplate = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const { brandId, templateId } = req.params;
        const result = await EnsPdfService.unpushTemplate(ensId, brandId, templateId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'PDF removed from brand'));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// DELETE /api/master/pdf/:id/delete
export const remove = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        const result = await EnsPdfService.remove(req.params.id, ensId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /api/master/pdf/brand/list — get logged-in user's brand PDFs
export const getForBrand = async (req, res) => {
    try {
        const brandId = req.user?.brandId || req.user?.userId;
        if (!brandId) {
            return res.status(statusMaker.badRequest)
                .json(successMessage(statusMaker.badRequest, 'Brand ID not found in user context'));
        }
        const result = await EnsPdfService.getForBrand(brandId);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};