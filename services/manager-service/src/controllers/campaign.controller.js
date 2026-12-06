import { CampaignService } from '../services/campaign.service.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';

// ─── Utility ─────────────────────────────────────────────────────────────────
const handleResult = (res, result, successMsg, successStatus = statusMaker.success) => {
  if (result.error) {
    return res.status(result.status || statusMaker.badRequest)
      .json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
  }
  return res.status(successStatus).json(successMessage(successStatus, successMsg, result.data || result));
};

// ─────────────────────────────────────────────────────────────────────────────
// SUPER ADMIN APIs
// ─────────────────────────────────────────────────────────────────────────────

export const createCampaign = async (req, res) => {
  try {
    const result = await CampaignService.create(req.body, req);
    return handleResult(res, result, 'Campaign created successfully', statusMaker.created || 201);
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const getAllCampaigns = async (req, res) => {
  try {
    const result = await CampaignService.getAll(req);
    return handleResult(res, result, 'Campaigns fetched successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const getCampaignById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('id is required')));
    }
    const result = await CampaignService.getById(id, req);
    return handleResult(res, result, 'Campaign fetched successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const updateCampaign = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('id is required')));
    }
    const result = await CampaignService.update(id, req.body, req);
    return handleResult(res, result, 'Campaign updated successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const deleteCampaign = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('id is required')));
    }
    const result = await CampaignService.delete(id, req);
    return handleResult(res, result, 'Campaign deleted successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const assignStores = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('id is required')));
    }
    const result = await CampaignService.assignStores(id, req.body, req);
    return handleResult(res, result, 'Stores assigned to campaign successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const unassignStores = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('id is required')));
    }
    const result = await CampaignService.unassignStores(id, req.body, req);
    return handleResult(res, result, 'Stores unassigned from campaign successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// STORE USER APIs
// ─────────────────────────────────────────────────────────────────────────────

export const getStoreCampaigns = async (req, res) => {
  try {
    const result = await CampaignService.getStoreAll(req);
    return handleResult(res, result, 'Campaigns fetched successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const getStoreCampaignById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('id is required')));
    }
    const result = await CampaignService.getStoreById(id, req);
    return handleResult(res, result, 'Campaign fetched successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const configureCampaign = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('id is required')));
    }
    const result = await CampaignService.configure(id, req.body, req);
    return handleResult(res, result, 'Campaign configured and activated successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const addCustomers = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('id is required')));
    }
    const result = await CampaignService.addCustomers(id, req.body, req);
    return handleResult(res, result, 'Customers added to campaign successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const removeCustomers = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('id is required')));
    }
    const result = await CampaignService.removeCustomers(id, req.body, req);
    return handleResult(res, result, 'Customers removed from campaign successfully');
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};
