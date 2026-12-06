import { SuperAdminUsersService } from '../services/superadminusers.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// ── CREATE ADMIN ──────────────────────────────────────────────────────────
export const createAdmin = async (req, res) => {
    try {
        const result = await SuperAdminUsersService.createAdmin(req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── GET ALL ADMINS ────────────────────────────────────────────────────────
export const getAllAdmins = async (req, res) => {
    try {
        const data = await SuperAdminUsersService.getAllAdmins(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── GET ADMIN BY ID ───────────────────────────────────────────────────────
export const getAdminById = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const admin = await SuperAdminUsersService.getAdminById(id, req);
        if (!admin) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, admin));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── UPDATE ADMIN ──────────────────────────────────────────────────────────
export const updateAdmin = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await SuperAdminUsersService.updateAdmin(id, req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── DELETE ADMIN ──────────────────────────────────────────────────────────
export const deleteAdmin = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await SuperAdminUsersService.deleteAdmin(id, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── ASSIGN ROLE TO ADMIN ──────────────────────────────────────────────────
export const assignRole = async (req, res) => {
    try {
        const { adminId, roleId } = req.body;
        if (!adminId || !roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await SuperAdminUsersService.assignRole(adminId, roleId, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        const status = result.created ? statusMaker.created : statusMaker.success;
        const msg = result.created ? apimessages.created : 'Role already assigned';
        return res.status(status).json(successMessage(status, msg, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── REVOKE ROLE FROM ADMIN ────────────────────────────────────────────────
export const revokeRole = async (req, res) => {
    try {
        const { adminId, roleId } = req.body;
        if (!adminId || !roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await SuperAdminUsersService.revokeRole(adminId, roleId, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};