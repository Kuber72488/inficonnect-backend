import { AdminUsersService } from '../services/managerUsers.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const createStaff = async (req, res) => {
    try {
        const result = await AdminUsersService.createStaff(req.body, req);
        if (result.error) {
            console.warn(`createStaff validation error: ${result.status} - ${result.error}`);
            return res.status(result.status).json(successMessage(result.status, result.error));
        }
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        console.error('createStaff exception:', {
            name: e.name,
            message: e.message,
            status: e.status,
            fields: e.fields,
            email: req.body?.email
        });
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getAllStaff = async (req, res) => {
    try {
        const data = await AdminUsersService.getAllStaff(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getStaffById = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const staff = await AdminUsersService.getStaffById(id, req);
        if (!staff) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, staff));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const updateStaff = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await AdminUsersService.updateStaff(id, req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const deleteStaff = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await AdminUsersService.deleteStaff(id, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const assignRole = async (req, res) => {
    try {
        const { staffId, roleId } = req.body;
        if (!staffId || !roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await AdminUsersService.assignRole(staffId, roleId, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        const status = result.created ? statusMaker.created : statusMaker.success;
        const msg = result.created ? apimessages.created : 'Role already assigned';
        return res.status(status).json(successMessage(status, msg, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const revokeRole = async (req, res) => {
    try {
        const { staffId, roleId } = req.body;
        if (!staffId || !roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await AdminUsersService.revokeRole(staffId, roleId, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getAvailableModules = async (req, res) => {
    try {
        const data = await AdminUsersService.getAvailableModules(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── GET AVAILABLE USER TYPES (staff-create dropdown) — NAYA ─────────────
export const getAvailableUserTypes = async (req, res) => {
    try {
        const data = await AdminUsersService.getAvailableUserTypes(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── GET ASSIGNABLE ROLES (Add-Staff "Role" dropdown) — NAYA ─────────────
// Single-step ab: sirf ek "Role" chuno, uska userType khud-ba-khud
// derive ho jata hai (koi alag "User Type" step nahi).
export const getAssignableRoles = async (req, res) => {
    try {
        const data = await AdminUsersService.getAssignableRoles(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};