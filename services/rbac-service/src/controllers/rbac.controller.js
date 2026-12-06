import { RBACService } from '../services/rbac.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// MODULES
export const getAllModules = async (req, res) => {
  try {
    const data = await RBACService.getAllModules(req);
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const getModuleById = async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const mod = await RBACService.getModuleById(id);
    if (!mod) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, mod));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const createModule = async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await RBACService.createModule({ name, description, createdBy: req.user.userId });
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const updateModule = async (req, res) => {
  try {
    const { id } = req.query;
    const { name, description, isActive } = req.body;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await RBACService.updateModule(id, { name, description, isActive });
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const deleteModule = async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await RBACService.deleteModule(id);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};

// ROLES
export const getAllRoles = async (req, res) => {
  try {
    const data = await RBACService.getAllRoles(req);
    if (data?.error) return res.status(data.status).json(successMessage(data.status, data.error));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const getMyCreatedRoles = async (req, res) => {
  try {
    const result = await RBACService.getMyCreatedRoles(req);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getRolesByBrand = async (req, res) => {
  try {
    const result = await RBACService.getRolesByBrand(req);
    if (result?.error) {
      return res.status(result.status || 400).json({ success: false, message: result.error });
    }
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getRoleById = async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const role = await RBACService.getRoleById(id, req);
    if (!role) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, role));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const createRole = async (req, res) => {
  try {
    const { name, description, type, permissions } = req.body;
    if (!name || !type) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await RBACService.createRole({ name, description, type, permissions }, req);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const updateRole = async (req, res) => {
  try {
    const { id } = req.query;
    const { name, description, isActive, permissions } = req.body;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await RBACService.updateRole(id, { name, description, isActive, permissions }, req);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const deleteRole = async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await RBACService.deleteRole(id, req);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};

// PERMISSIONS
export const upsertPermission = async (req, res) => {
  try {
    let permissions = req.body;

    // Convert single object to array format if needed
    if (!Array.isArray(permissions)) permissions = [permissions];

    // Validate all entries
    const invalid = permissions.some(p => !p.roleId || !p.moduleId);
    if (invalid) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

    const results = await RBACService.upsertPermissions(permissions, req);
    if (results.error) return res.status(results.status).json(successMessage(results.status, results.error));

    const allCreated = results.data.every(r => r.created);
    const status = allCreated ? statusMaker.created : statusMaker.success;
    const msg = allCreated ? apimessages.created : apimessages.updated;

    return res.status(status).json(successMessage(status, msg, results.data.map(r => r.data)));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const removePermission = async (req, res) => {
  try {
    const { roleId, moduleId } = req.body;
    if (!roleId || !moduleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await RBACService.removePermission({ roleId, moduleId }, req);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const getRolePermissions = async (req, res) => {
  try {
    const { id: roleId } = req.query;
    if (!roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const permissions = await RBACService.getRolePermissions(roleId, req);
    if (permissions === null) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, permissions));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};
export const checkPermission = async (req, res) => {
  try {
    const { userId, moduleName, action } = req.body;
    if (!userId || !moduleName || !action) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const allowed = await RBACService.hasPermission({ userId, moduleName, action });
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, { allowed }));
  } catch (e) { return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e)); }
};