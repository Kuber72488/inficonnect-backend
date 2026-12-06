import { StoreProductService } from '../services/storeProduct.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

export const assignProducts = async (req, res) => {
  try {
    const { storeId, productIds, variantIds } = req.body;
    if (!storeId) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: 'storeId is required' }));
    }
    const hasProducts = Array.isArray(productIds) && productIds.length > 0;
    const hasVariants = Array.isArray(variantIds) && variantIds.length > 0;
    if (!hasProducts && !hasVariants) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: 'At least one of productIds or variantIds must be provided as a non-empty array' }));
    }

    const userObj = {
      brandId: req.user?.brandId,
      userId: req.user?.userId
    };

    const result = await StoreProductService.assignProductsToStore(req.body, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Products assigned to store successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const unassignProducts = async (req, res) => {
  try {
    const { storeId, productIds, variantIds } = req.body;
    if (!storeId) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: 'storeId is required' }));
    }
    const hasProducts = Array.isArray(productIds) && productIds.length > 0;
    const hasVariants = Array.isArray(variantIds) && variantIds.length > 0;
    if (!hasProducts && !hasVariants) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: 'At least one of productIds or variantIds must be provided as a non-empty array' }));
    }

    const userObj = {
      brandId: req.user?.brandId
    };

    const result = await StoreProductService.unassignProductsFromStore(req.body, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Products unassigned from store successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const listProductsByStore = async (req, res) => {
  try {
    const { storeId } = req.params;
    const userObj = {
      brandId: req.user?.brandId
    };

    const result = await StoreProductService.listStoreProducts(storeId, req.query, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.notFound)
        .json(errorMessage(result.status || statusMaker.notFound, { message: result.error }));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Store products fetched successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const updateMappingStatus = async (req, res) => {
  try {
    const { storeId, productId, variantId, status } = req.body;
    if (!storeId || !status) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: 'storeId and status are required' }));
    }
    if (!productId && !variantId) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: 'Either productId or variantId must be provided' }));
    }

    const userObj = {
      brandId: req.user?.brandId
    };

    const result = await StoreProductService.updateProductMappingStatus(req.body, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Product mapping status updated successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};
