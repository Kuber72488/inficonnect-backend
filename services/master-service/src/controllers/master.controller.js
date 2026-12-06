import { MasterService } from '../services/master.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const getBrandUsers = async (req, res) => {
  try {
    const data = await MasterService.getBrandUsers(req);
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getBrandById = async (req, res) => {
  try {
    const { id, parentId } = req.query;
    if (!id || !parentId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

    const data = await MasterService.getBrandById(id, parentId);
    if (!data) return res.status(statusMaker.notFound).json(successMessage(statusMaker.notFound, apimessages.notFound));

    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const update = async (req, res) => {
  try {
    const { id, parentId } = req.query;
    const { name, email, phone, isActive, permissions } = req.body;

    if (!id)
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Brand id is required.'));

    if (!parentId)
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'parentId is required.'));

    if (name === undefined && email === undefined && phone === undefined && isActive === undefined && !permissions)
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'At least one field to update is required.'));

    // ✅ Field-level validations matching create / register
    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(statusMaker.badRequest)
          .json(successMessage(statusMaker.badRequest, 'Name is required.'));
      }
    }

    if (email !== undefined) {
      if (typeof email !== 'string' || !email.trim()) {
        return res.status(statusMaker.badRequest)
          .json(successMessage(statusMaker.badRequest, 'Email is required.'));
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) {
        return res.status(statusMaker.badRequest)
          .json(successMessage(statusMaker.badRequest, 'Please provide a valid email address.'));
      }
    }

    if (phone !== undefined) {
      if (typeof phone !== 'string' || !phone.trim()) {
        return res.status(statusMaker.badRequest)
          .json(successMessage(statusMaker.badRequest, 'Phone number is required.'));
      }
      const phoneRegex = /^\+?[0-9]{10,15}$/;
      if (!phoneRegex.test(phone.trim())) {
        return res.status(statusMaker.badRequest)
          .json(successMessage(statusMaker.badRequest, 'Please provide a valid phone number.'));
      }
    }

    const result = await MasterService.update(req);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const deleted = async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

    const result = await MasterService.deleted(id);
    if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getBrandStores = async (req, res) => {
  try {
    const { brandId } = req.params;
    if (!brandId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

    const result = await MasterService.getStoresByBrand(brandId, req.user);
    if (result.error) {
      const errorResponse = {
        message: result.error,
        retryable: result.retryable || false
      };
      return res.status(result.status).json(successMessage(result.status, result.error, errorResponse));
    }

    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getStoreUsers = async (req, res) => {
  try {
    const { storeId } = req.params;
    if (!storeId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

    const result = await MasterService.getStoreUsers(storeId, req.user);
    if (result.error) {
      const errorResponse = {
        message: result.error,
        retryable: result.retryable || false
      };
      return res.status(result.status).json(successMessage(result.status, result.error, errorResponse));
    }

    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getStoreById = async (req, res) => {
  try {
    const { storeId } = req.params;
    if (!storeId) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

    const result = await MasterService.getStoreById(storeId, req.user);
    if (result.error) {
      const errorResponse = {
        message: result.error,
        retryable: result.retryable || false
      };
      return res.status(result.status).json(successMessage(result.status, result.error, errorResponse));
    }

    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getDashboardSummary = async (req, res) => {
  try {
    const data = await MasterService.getDashboardSummary(req);
    if (data?.error) {
      return res.status(data.status || statusMaker.badRequest).json(errorMessage(data.status || statusMaker.badRequest, new Error(data.error)));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};
