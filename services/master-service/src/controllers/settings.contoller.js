import { SettingsService } from '../services/settings.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const get = async (req, res) => {
    try {
        const brandId = req.query.brandId || req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const data = await SettingsService.get(brandId);
        if (!data) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const create = async (req, res) => {
    try {
        const brandId = req.user?.userId;
        const parentId = req.user?.parentId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await SettingsService.create(brandId, parentId, req.body, req.user?.userId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const update = async (req, res) => {
    try {
        const brandId = req.user?.userId;
        if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await SettingsService.update(brandId, req.body, req.user?.userId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};