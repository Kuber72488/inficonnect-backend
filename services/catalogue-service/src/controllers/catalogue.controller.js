import { CatalogueService } from '../services/catalogue.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const getAllItems = async (req, res) => {
  try {
    const data = await CatalogueService.getAllItems(req);
    return res
      .status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getItemById = async (req, res) => {
  try {
    const { id }  = req.query;
    const parentId = req.query.parentId ? req.query.parentId : req.user?.parentId;

    if (!id) {
      return res
        .status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));
    }

    const item = await CatalogueService.getItemById(id, parentId);
    if (!item) {
      return res
        .status(statusMaker.notFound)
        .json(successMessage(statusMaker.notFound, apimessages.notFound));
    }

    return res
      .status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.fetched, item));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const createItem = async (req, res) => {
  try {
    const { name } = req.body;

    if (!name) {
      return res
        .status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));
    }

    const result = await CatalogueService.createItem(req);

    if (result.error) {
      return res
        .status(result.status)
        .json(successMessage(result.status, result.error));
    }

    return res
      .status(statusMaker.created)
      .json(successMessage(statusMaker.created, apimessages.created, result.data));
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res
        .status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Item name already exists'));
    }
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const updateItem = async (req, res) => {
  try {
    const { id, name } = req.body;

    if (!id || !name) {
      return res
        .status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));
    }

    const result = await CatalogueService.updateItem(id, req);

    if (result.error) {
      return res
        .status(result.status)
        .json(successMessage(result.status, result.error));
    }

    return res
      .status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.updated, result.data));
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res
        .status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Item name already exists'));
    }
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const deleteItem = async (req, res) => {
  try {
    const { id, parentId: queryParentId } = req.query;
    const parentId = queryParentId || req.user?.parentId;

    if (!id) {
      return res
        .status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));
    }

    const result = await CatalogueService.deleteItem(id, parentId);

    if (result.error) {
      return res
        .status(result.status)
        .json(successMessage(result.status, result.error));
    }

    return res
      .status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.deleted));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};
