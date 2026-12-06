import { CouponService } from '../services/coupon.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

export const createCoupon = async (req, res) => {
  try {
    const result = await CouponService.create(req.body, req);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
    }
    return res.status(statusMaker.created).json(successMessage(statusMaker.created, 'Coupon created successfully', result.data));
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const getAllCoupons = async (req, res) => {
  try {
    const result = await CouponService.getAll(req);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Coupons fetched successfully', result.data));
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const getCouponById = async (req, res) => {
  try {
    const id = req.params.id || req.query.id;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('Coupon ID is required in query or path parameters')));
    }
    const result = await CouponService.getById(id, req);
    if (result.error) {
      return res.status(result.status || statusMaker.notFound).json(errorMessage(result.status || statusMaker.notFound, new Error(result.error)));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Coupon fetched successfully', result.data));
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const updateCoupon = async (req, res) => {
  try {
    const id = req.params.id || req.query.id;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('Coupon ID is required in query or path parameters')));
    }
    const result = await CouponService.update(id, req.body, req);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Coupon updated successfully', result.data));
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const deleteCoupon = async (req, res) => {
  try {
    const id = req.params.id || req.query.id;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, new Error('Coupon ID is required in query or path parameters')));
    }
    const result = await CouponService.delete(id, req);
    if (result.error) {
      return res.status(result.status || statusMaker.notFound).json(errorMessage(result.status || statusMaker.notFound, new Error(result.error)));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Coupon deleted successfully', result.data));
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const validateCoupon = async (req, res) => {
  try {
    const result = await CouponService.validateCoupon(req.body, req);
    if (result.error && !result.data) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Coupon validated successfully', result.data));
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};

export const getPublicCoupons = async (req, res) => {
  try {
    const result = await CouponService.getPublicCoupons(req);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Coupons fetched successfully', result.data));
  } catch (e) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
  }
};
