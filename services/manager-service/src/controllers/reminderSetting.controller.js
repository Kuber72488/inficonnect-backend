import { ReminderSettingService } from '../services/reminderSetting.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// POST /api/manager/reminders/settings/global
// Body: { unit: 'days', value: 2 }
export const setGlobalSetting = async (req, res) => {
    try {
        const result = await ReminderSettingService.setGlobal(req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// POST /api/manager/reminders/settings/override
// Body: { catalogueId: 5, unit: 'minutes', value: 30 }
export const setCatalogueOverride = async (req, res) => {
    try {
        const result = await ReminderSettingService.setCatalogueOverride(req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// GET /api/manager/reminders/settings
export const getMySettings = async (req, res) => {
    try {
        const result = await ReminderSettingService.getMySettings(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// PUT /api/manager/reminders/settings/toggle?id=
export const toggleSetting = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
        const result = await ReminderSettingService.toggle(id, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// DELETE /api/manager/reminders/settings/override?catalogueId=
export const deleteOverride = async (req, res) => {
    try {
        const { catalogueId } = req.query;
        if (!catalogueId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
        const result = await ReminderSettingService.deleteOverride(catalogueId, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};