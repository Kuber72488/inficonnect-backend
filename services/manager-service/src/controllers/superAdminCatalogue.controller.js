import { CatalogueService } from '../services/superAdminCatalogue.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const createCatalogue = async (req, res) => {
    try {
        const result = await CatalogueService.create(req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getAllCatalogues = async (req, res) => {
    try {
        const data = await CatalogueService.getAll(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getCataloguesByStore = async (req, res) => {
    try {
        const data = await CatalogueService.getByStore(req);
        if (data.error) return res.status(data.status || statusMaker.badRequest).json(successMessage(data.status || statusMaker.badRequest, data.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getCatalogueById = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error(apimessages.missing)));

        const data = await CatalogueService.getById(id, req);
        if (!data) return res.status(statusMaker.notFound).json(errorMessage(statusMaker.notFound, new Error(apimessages.notFound)));
        if (data.error) return res.status(data.status).json(errorMessage(data.status, new Error(data.error)));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const updateCatalogue = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await CatalogueService.update(id, req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const deleteCatalogue = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await CatalogueService.delete(id, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const addProduct = async (req, res) => {
    try {
        const { id: catalogueId } = req.query;
        if (!catalogueId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await CatalogueService.addProduct(catalogueId, req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const removeProduct = async (req, res) => {
    try {
        const catalogueId = req.query.id || req.query.catalogueId;
        const { variantId, variantIds, variants } = req.body || {};

        if (!catalogueId) {
            return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'catalogueId (in query as "id" or "catalogueId") is required'));
        }

        const hasIdentifier = variantId || variantIds || variants || Array.isArray(req.body);
        if (!hasIdentifier) {
            return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'At least one variantId must be provided in request body'));
        }

        const result = await CatalogueService.removeProduct(catalogueId, req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));

        // const realProductId = result.data?.realProductId;
        // const responseData = { ...result.data };
        // delete responseData.realProductId;

        // const msg = realProductId ? `Product/Variant associated with Product ID ${realProductId} removed successfully` : 'Product/variant removed successfully';
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, "Variant removed successfully",
            result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const shareCatalogue = async (req, res) => {
    try {
        const { id: catalogueId } = req.query;
        if (!catalogueId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        // req.file → multer se uploaded PDF (optional)
        const result = await CatalogueService.share(catalogueId, req, req.file);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, { message: result.error }));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Share link generated', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// PUBLIC — no auth — microsite ke liye
export const getByToken = async (req, res) => {
    try {
        const { token } = req.query;
        const result = await CatalogueService.getByToken(token, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const assignStoresToCatalogue = async (req, res) => {
    try {
        const result = await CatalogueService.assignStores(req.body, req);
        if (result.error) return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, result.data.message || apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const unassignStoresFromCatalogue = async (req, res) => {
    try {
        const result = await CatalogueService.unassignStores(req.body, req);
        if (result.error) return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, result.data.message || apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};