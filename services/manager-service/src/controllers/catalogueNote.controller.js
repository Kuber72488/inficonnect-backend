import { CatalogueNoteService } from '../services/catalogueNote.service.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';

export const createNote = async (req, res) => {
    try {
        const result = await CatalogueNoteService.create(req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Note created successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getAllNotes = async (req, res) => {
    try {
        const result = await CatalogueNoteService.getAll(req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Notes fetched', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getNoteById = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'id is required'));
        const result = await CatalogueNoteService.getById(id, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Note fetched', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const updateNote = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'id is required'));
        const result = await CatalogueNoteService.update(id, req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Note updated successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const deleteNote = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'id is required'));
        const result = await CatalogueNoteService.delete(id, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Note deleted successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getNoteConfiguration = async (req, res) => {
    try {
        const result = await CatalogueNoteService.getConfiguration(req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Note configuration fetched', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const updateNoteConfiguration = async (req, res) => {
    try {
        const result = await CatalogueNoteService.updateConfiguration(req.body, req);
        if (result.error) return res.status(result.status).json(errorMessage(result.status, new Error(result.error)));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Note configuration updated successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};
