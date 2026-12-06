import { EnsMailSettingService } from '../services/ensMailSetting.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// GET mail settings for the logged-in ens
export const get = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        if (!ensId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const data = await EnsMailSettingService.get(ensId);
        if (!data) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST create mail settings
export const create = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        if (!ensId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await EnsMailSettingService.create(ensId, req.body, ensId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// PUT update mail settings
export const update = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        if (!ensId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await EnsMailSettingService.update(ensId, req.body, ensId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// DELETE mail settings
export const remove = async (req, res) => {
    try {
        const ensId = req.user?.userId;
        if (!ensId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await EnsMailSettingService.remove(ensId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};