import { CustomerService } from '../services/customer.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const createCustomer = async (req, res) => {
    try {
        const result = await CustomerService.create(req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getAllCustomers = async (req, res) => {
    try {
        const data = await CustomerService.getAll(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getCustomerById = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error(apimessages.missing)));

        const data = await CustomerService.getById(id, req);
        if (!data) return res.status(statusMaker.notFound).json(errorMessage(statusMaker.notFound, new Error(apimessages.notFound)));
        if (data.error) return res.status(data.status).json(errorMessage(data.status, new Error(data.error)));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const updateCustomer = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await CustomerService.update(id, req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const deleteCustomer = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await CustomerService.delete(id, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const bulkCreateCustomers = async (req, res) => {
    try {
        const result = await CustomerService.bulkCreate(req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getCustomersByStore = async (req, res) => {
    try {
        const result = await CustomerService.getByStore(req);
        if (result.error) return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};