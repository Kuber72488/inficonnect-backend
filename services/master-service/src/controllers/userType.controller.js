import { UserTypeService } from '../services/userType.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const getAllUserTypes = async (req, res) => {
    try {
        const data = await UserTypeService.getAll(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const getUserTypeById = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const data = await UserTypeService.getById(id);
        if (!data) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const createUserType = async (req, res) => {
    try {
        const { name, label, description, hierarchy } = req.body;
        if (!name) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await UserTypeService.create({ name, label, description, hierarchy }, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const updateUserType = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const { label, description, isActive, hierarchy } = req.body;
        const result = await UserTypeService.update(id, { label, description, isActive, hierarchy }, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const deleteUserType = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await UserTypeService.delete(id);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};