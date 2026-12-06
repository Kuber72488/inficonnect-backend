import { ContactFormService } from '../services/form.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// ── CREATE ─────────────────────────────────────────────────────────
export const create = async (req, res) => {
    try {
        const result = await ContactFormService.create(req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── GET ALL ───────────────────────────────────────────────────────────────
// super_admin → apne brand ki entries
export const getAll = async (req, res) => {
    try {
        const data = await ContactFormService.getAll(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── GET BY ID ─────────────────────────────────────────────────────────────
export const getById = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: apimessages.missing }));

        const data = await ContactFormService.getById(id, req);
        if (!data) return res.status(statusMaker.notFound).json(errorMessage(statusMaker.notFound, { message: apimessages.notFound }));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── UPDATE ────────────────────────────────────────────────────────────────
// Body: { name?, email?, contactNumber?, companyName?, isActive? }
export const update = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: apimessages.missing }));

        const result = await ContactFormService.update(id, req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, { message: result.error }));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── DELETE ────────────────────────────────────────────────────────────────
export const deleted = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: apimessages.missing }));

        const result = await ContactFormService.delete(id, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, { message: result.error }));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── ENS UPDATE — contacted + internalNotes ───────────────────────────
export const updateByEns = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: apimessages.missing }));

        const result = await ContactFormService.updateByEns(id, req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, { message: result.error }));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};