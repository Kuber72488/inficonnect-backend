import { UserService } from '../services/user.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const getAllUsers = async (req, res) => {
  try {
    const data = await UserService.getAllUsers(req);
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getUserById = async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const user = await UserService.getUserById(id, req);
    if (!user) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, user));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const updateUser = async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await UserService.updateUser(id, req);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const deleteUser = async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await UserService.deleteUser(id, req);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const assignRole = async (req, res) => {
  try {
    const { userId, roleId } = req.body;
    if (!userId || !roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await UserService.assignRole(userId, roleId, req);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const revokeRole = async (req, res) => {
  try {
    const { userId, roleId } = req.body;
    if (!userId || !roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
    const result = await UserService.revokeRole(userId, roleId);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getAvailableModules = async (req, res) => {
  try {
    const data = await UserService.getAvailableModules(req);
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};
// import { UserService } from '../services/user.service.js';
// import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
// import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
// import { apimessages } from '../../../../shared/helpers/message.js';

// export const getAllUsers = async (req, res) => {
//   try {
//     const data = await UserService.getAllUsers(req);
//     return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
//   } catch (error) {
//     return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
//   }
// };

// export const getUserById = async (req, res) => {
//   try {
//     const { id } = req.query;
//     if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
//     const user = await UserService.getUserById(id, req);
//     if (!user) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));
//     return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, user));
//   } catch (error) {
//     return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
//   }
// };

// export const updateUser = async (req, res) => {
//   try {
//     const { id } = req.query;
//     if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
//     const result = await UserService.updateUser(id, req);
//     if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
//     return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
//   } catch (error) {
//     return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
//   }
// };

// export const deleteUser = async (req, res) => {
//   try {
//     const { id } = req.query;
//     if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
//     const result = await UserService.deleteUser(id, req);
//     if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
//     return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
//   } catch (error) {
//     return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
//   }
// };

// export const assignRole = async (req, res) => {
//   try {
//     const { userId, roleId } = req.body;
//     if (!userId || !roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
//     const result = await UserService.assignRole(userId, roleId, req.user.userId);
//     if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
//     return res.status(statusMaker.created).json(successMessage(statusMaker.created, apimessages.created, result.data));
//   } catch (error) {
//     return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
//   }
// };

// export const revokeRole = async (req, res) => {
//   try {
//     const { userId, roleId } = req.body;
//     if (!userId || !roleId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));
//     const result = await UserService.revokeRole(userId, roleId);
//     if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
//     return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
//   } catch (error) {
//     return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
//   }
// };