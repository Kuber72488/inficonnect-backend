import { Op } from 'sequelize';
import { Coupon, Catalogue } from '../../../../shared/models/index.js';

async function _autoExpireCoupons(brandId = null) {
  try {
    const now = new Date();
    const whereClause = {
      endDate: { [Op.lt]: now },
      isActive: true,
    };
    if (brandId) whereClause.brandId = brandId;
    await Coupon.update({ isActive: false }, { where: whereClause });
  } catch (err) {
    console.error('[AutoExpireCoupons Error]', err);
  }
}

export class CouponService {
  /**
   * CREATE COUPON
   */
  static async create(body, req) {
    const brandId = req.user?.brandId;
    const staffId = req.user?.userId || req.user?.id;

    if (!brandId) {
      return { error: 'Brand ID is missing from user context', status: 400 };
    }

    const {
      code,
      name,
      description,
      discountType,
      discountValue,
      minimumOrderValue,
      maximumDiscount,
      startDate,
      endDate,
      usageLimit,
      isActive,
    } = body || {};

    // Validations
    if (!code || typeof code !== 'string' || !code.trim()) {
      return { error: 'Coupon code is required', status: 400 };
    }

    if (!name || typeof name !== 'string' || !name.trim()) {
      return { error: 'Coupon name is required', status: 400 };
    }

    if (!discountType || !['percentage', 'fixed'].includes(discountType)) {
      return { error: 'discountType must be either "percentage" or "fixed"', status: 400 };
    }

    if (discountValue === undefined || isNaN(Number(discountValue)) || Number(discountValue) <= 0) {
      return { error: 'discountValue must be greater than 0', status: 400 };
    }

    if (discountType === 'percentage' && Number(discountValue) > 100) {
      return { error: 'Percentage discount value cannot exceed 100', status: 400 };
    }

    if (minimumOrderValue !== undefined && (isNaN(Number(minimumOrderValue)) || Number(minimumOrderValue) < 0)) {
      return { error: 'minimumOrderValue cannot be negative', status: 400 };
    }

    if (maximumDiscount !== undefined && maximumDiscount !== null && (isNaN(Number(maximumDiscount)) || Number(maximumDiscount) < 0)) {
      return { error: 'maximumDiscount cannot be negative', status: 400 };
    }

    if (!startDate || !endDate) {
      return { error: 'Both startDate and endDate are required', status: 400 };
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return { error: 'Invalid startDate or endDate format', status: 400 };
    }

    if (start >= end) {
      return { error: 'startDate must be before endDate', status: 400 };
    }

    if (usageLimit !== undefined && usageLimit !== null && (isNaN(Number(usageLimit)) || Number(usageLimit) <= 0)) {
      return { error: 'usageLimit, if provided, must be greater than 0', status: 400 };
    }

    const normalizedCode = code.trim().toUpperCase();

    // Check duplicate code per brand
    const existing = await Coupon.findOne({ where: { brandId, code: normalizedCode } });
    if (existing) {
      return { error: `Coupon code '${normalizedCode}' already exists for this brand`, status: 409 };
    }

    try {
      const coupon = await Coupon.create({
        brandId,
        code: normalizedCode,
        name: name.trim(),
        description: description ? description.trim() : null,
        discountType,
        discountValue: Number(discountValue),
        minimumOrderValue: minimumOrderValue !== undefined ? Number(minimumOrderValue) : 0.00,
        maximumDiscount: maximumDiscount !== undefined && maximumDiscount !== null ? Number(maximumDiscount) : null,
        startDate: start,
        endDate: end,
        usageLimit: usageLimit !== undefined && usageLimit !== null ? Number(usageLimit) : null,
        usedCount: 0,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        createdBy: staffId || null,
        updatedBy: staffId || null,
      });

      return { data: coupon, status: 201 };
    } catch (err) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        return { error: `Coupon code '${normalizedCode}' already exists for this brand`, status: 409 };
      }
      throw err;
    }
  }

  /**
   * GET ALL COUPONS
   */
  static async getAll(req) {
    const brandId = req.user?.brandId;
    if (!brandId) {
      return { error: 'Brand ID is missing from user context', status: 400 };
    }

    // Auto-expire any coupons whose endDate has passed
    await _autoExpireCoupons(brandId);

    let { page = 1, limit = 10, search, isActive, discountType } = req.query || {};
    page = Math.max(1, Number(page) || 1);
    limit = Math.max(1, Number(limit) || 10);
    const offset = (page - 1) * limit;

    const whereClause = { brandId };

    if (search && typeof search === 'string' && search.trim()) {
      const keyword = search.trim();
      whereClause[Op.or] = [
        { code: { [Op.iLike]: `%${keyword}%` } },
        { name: { [Op.iLike]: `%${keyword}%` } },
      ];
    }

    if (isActive !== undefined && isActive !== null && isActive !== '') {
      whereClause.isActive = isActive === 'true' || isActive === true;
    }

    if (discountType && ['percentage', 'fixed'].includes(discountType)) {
      whereClause.discountType = discountType;
    }

    const { count, rows } = await Coupon.findAndCountAll({
      where: whereClause,
      limit,
      offset,
      order: [['createdAt', 'DESC']],
    });

    const totalPages = Math.ceil(count / limit);

    return {
      data: {
        totalRecords: count,
        totalPages,
        currentPage: page,
        limit,
        data: rows,
      },
    };
  }

  /**
   * GET COUPON BY ID
   */
  static async getById(id, req) {
    const brandId = req.user?.brandId;
    if (!brandId) {
      return { error: 'Brand ID is missing from user context', status: 400 };
    }

    // Auto-expire any coupons whose endDate has passed
    await _autoExpireCoupons(brandId);

    const coupon = await Coupon.findOne({
      where: {
        id: Number(id),
        brandId,
      },
    });

    if (!coupon) {
      return { error: 'Coupon not found or access denied', status: 404 };
    }

    return { data: coupon };
  }

  /**
   * UPDATE COUPON (Only isActive true/false status update allowed)
   */
  static async update(id, body, req) {
    const brandId = req.user?.brandId;
    const staffId = req.user?.userId || req.user?.id;

    if (!brandId) {
      return { error: 'Brand ID is missing from user context', status: 400 };
    }

    const coupon = await Coupon.findOne({
      where: {
        id: Number(id),
        brandId,
      },
    });

    if (!coupon) {
      return { error: 'Coupon not found or access denied', status: 404 };
    }

    const { isActive } = body || {};

    if (isActive === undefined || isActive === null) {
      return { error: 'isActive (boolean true/false) is required in request body', status: 400 };
    }

    const newIsActive = isActive === true || isActive === 'true';

    await coupon.update({
      isActive: newIsActive,
      updatedBy: staffId || null,
    });

    return { data: coupon };
  }

  /**
   * DELETE COUPON
   */
  static async delete(id, req) {
    const brandId = req.user?.brandId;
    if (!brandId) {
      return { error: 'Brand ID is missing from user context', status: 400 };
    }

    const coupon = await Coupon.findOne({
      where: {
        id: Number(id),
        brandId,
      },
    });

    if (!coupon) {
      return { error: 'Coupon not found or access denied', status: 404 };
    }

    await coupon.destroy();
    return { data: { message: 'Coupon deleted successfully' } };
  }

  /**
   * VALIDATE COUPON
   */
  static async validateCoupon(body, req) {
    const effectiveBrandId = req?.user?.brandId || body?.brandId;
    const { code, orderAmount } = body || {};

    if (!effectiveBrandId) {
      return { valid: false, error: 'Brand ID is missing', status: 400 };
    }

    // Auto-expire any coupons whose endDate has passed
    await _autoExpireCoupons(effectiveBrandId);

    if (!code || typeof code !== 'string' || !code.trim()) {
      return { valid: false, error: 'Coupon code is required', status: 400 };
    }

    if (orderAmount === undefined || isNaN(Number(orderAmount)) || Number(orderAmount) < 0) {
      return { valid: false, error: 'orderAmount must be a non-negative number', status: 400 };
    }

    const normalizedCode = code.trim().toUpperCase();

    const coupon = await Coupon.findOne({
      where: {
        brandId: effectiveBrandId,
        code: normalizedCode,
      },
    });

    if (!coupon) {
      return { valid: false, error: 'Invalid coupon code', status: 404 };
    }

    if (!coupon.isActive) {
      return { valid: false, error: 'Coupon is inactive', status: 400 };
    }

    const now = new Date();
    if (now < new Date(coupon.startDate)) {
      return { valid: false, error: 'Coupon is not active yet', status: 400 };
    }

    if (now > new Date(coupon.endDate)) {
      return { valid: false, error: 'Coupon has expired', status: 400 };
    }

    if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
      return { valid: false, error: 'Coupon usage limit reached', status: 400 };
    }

    const amt = Number(orderAmount);
    const minOrderVal = Number(coupon.minimumOrderValue);
    if (amt < minOrderVal) {
      return {
        valid: false,
        error: `Minimum order amount of ₹${minOrderVal} required for this coupon`,
        status: 400,
      };
    }

    // Calculate discount
    let calculatedDiscount = 0;
    const discVal = Number(coupon.discountValue);

    if (coupon.discountType === 'percentage') {
      calculatedDiscount = (amt * discVal) / 100;
      if (coupon.maximumDiscount !== null && coupon.maximumDiscount !== undefined) {
        const maxDisc = Number(coupon.maximumDiscount);
        if (calculatedDiscount > maxDisc) {
          calculatedDiscount = maxDisc;
        }
      }
    } else if (coupon.discountType === 'fixed') {
      calculatedDiscount = discVal;
    }

    // Never exceed order amount
    const discountAmount = Math.min(calculatedDiscount, amt);
    const finalAmount = Math.max(0, amt - discountAmount);

    return {
      data: {
        valid: true,
        coupon: {
          code: coupon.code,
          discountType: coupon.discountType,
          discountValue: discVal,
        },
        orderAmount: amt,
        discountAmount: Number(discountAmount.toFixed(2)),
        finalAmount: Number(finalAmount.toFixed(2)),
      },
    };
  }

  /**
   * GET PUBLIC COUPONS (No Auth Token Required - Public Storefront)
   * GET /api/customer/coupons/getPublic?brandId=2 (or ?token=shareToken)
   */
  static async getPublicCoupons(req) {
    let { brandId, token, shareToken, page = 1, limit = 10 } = req.query || {};

    let resolvedBrandId = brandId ? Number(brandId) : null;
    const tokenVal = token || shareToken;

    if (!resolvedBrandId && tokenVal) {
      const catalogue = await Catalogue.findOne({
        where: { shareToken: tokenVal.toString().trim(), isActive: true },
        attributes: ['id', 'brandId'],
      });
      if (catalogue) {
        resolvedBrandId = catalogue.brandId;
      }
    }

    if (!resolvedBrandId) {
      return { error: 'brandId or token is required in query parameters', status: 400 };
    }

    // Auto-expire any coupons whose endDate has passed
    await _autoExpireCoupons(resolvedBrandId);

    page = Math.max(1, Number(page) || 1);
    limit = Math.max(1, Number(limit) || 10);
    const offset = (page - 1) * limit;

    const now = new Date();

    const whereClause = {
      brandId: resolvedBrandId,
      isActive: true,
      startDate: { [Op.lte]: now },
      endDate: { [Op.gte]: now },
    };

    const { count, rows } = await Coupon.findAndCountAll({
      where: whereClause,
      limit,
      offset,
      order: [['createdAt', 'DESC']],
    });

    const totalPages = Math.ceil(count / limit);

    return {
      data: {
        totalRecords: count,
        totalPages,
        currentPage: page,
        limit,
        data: rows,
      },
    };
  }
}
