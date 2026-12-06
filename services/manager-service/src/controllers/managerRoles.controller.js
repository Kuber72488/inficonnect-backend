import { ManagerRolesService } from '../services/managerRoles.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// ── GET ALL ROLES ─────────────────────────────────────────────────────────
export const getAllRoles = async (req, res) => {
    try {
        const data = await ManagerRolesService.getAllRoles(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── GET ROLE BY ID ────────────────────────────────────────────────────────
export const getRoleById = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const role = await ManagerRolesService.getRoleById(id, req);
        if (!role) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, role));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── CREATE ROLE ───────────────────────────────────────────────────────────
export const createRole = async (req, res) => {
    try {
        const { name, description, type, typeLabel } = req.body;
        if (!name) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await ManagerRolesService.createRole({ name, description, type, typeLabel }, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── UPDATE ROLE ───────────────────────────────────────────────────────────
export const updateRole = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const { name, description, isActive } = req.body;
        const result = await ManagerRolesService.updateRole(id, { name, description, isActive }, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── DELETE ROLE ───────────────────────────────────────────────────────────
export const deleteRole = async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await ManagerRolesService.deleteRole(id, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── GET ROLE PERMISSIONS ──────────────────────────────────────────────────
export const getRolePermissions = async (req, res) => {
    try {
        const { id: roleId } = req.query;
        if (!roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const permissions = await ManagerRolesService.getRolePermissions(roleId, req);
        if (permissions === null) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, permissions));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── UPSERT PERMISSIONS ────────────────────────────────────────────────────
// Single object ya array dono accept karta hai
export const upsertPermission = async (req, res) => {
    try {
        let permissions = req.body;
        if (!Array.isArray(permissions)) permissions = [permissions];

        const invalid = permissions.some(p => !p.roleId || !p.moduleId);
        if (invalid) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const results = await ManagerRolesService.upsertPermissions(permissions, req);
        if (results.error) return res.status(results.status).json(successMessage(results.status, results.error));

        const allCreated = results.data.every(r => r.created);
        const status = allCreated ? statusMaker.created : statusMaker.success;
        const msg = allCreated ? apimessages.created : apimessages.updated;

        return res.status(status).json(successMessage(status, msg, results.data.map(r => r.data)));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── REMOVE PERMISSION ─────────────────────────────────────────────────────
export const removePermission = async (req, res) => {
    try {
        const { roleId, moduleId } = req.body;
        if (!roleId || !moduleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await ManagerRolesService.removePermission({ roleId, moduleId }, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ── GET AVAILABLE MODULES ─────────────────────────────────────────────────
export const getAvailableModules = async (req, res) => {
    try {
        const data = await ManagerRolesService.getAvailableModules(req);
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};