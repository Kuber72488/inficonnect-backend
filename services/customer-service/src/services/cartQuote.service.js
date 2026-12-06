import crypto from 'crypto';
import { Op } from 'sequelize';
import {
  sequelize,
  Catalogue,
  CatalogueProduct,
  Product,
  ProductVariant,
  MicrositeConfig,
  Coupon,
  CartQuote,
} from '../../../../shared/models/index.js';

// Helper for 2 decimal rounding
function roundMoney(val) {
  const num = Number(val);
  if (isNaN(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export class CartQuoteService {
  /**
   * CALCULATE CART QUOTE (Microsite Cart / Payment Calculation API)
   * POST /api/customer/microsite/cart/calculate?token=<SHARE_TOKEN>
   */
  static async calculateCartQuote(req) {
    const token = req.query?.token || req.body?.token;
    if (!token || typeof token !== 'string' || !token.trim()) {
      return { error: 'Share token is required in query parameter (?token=...)', status: 400 };
    }

    const cleanToken = token.trim();

    // 1. Resolve Share Token -> Catalogue & Brand
    const catalogue = await Catalogue.findOne({
      where: { shareToken: cleanToken, isActive: true },
    });

    if (!catalogue) {
      return { error: 'Invalid, inactive, or expired catalogue share link', status: 404 };
    }

    // Expiry check
    if (catalogue.shareTokenNeverExpires !== true && catalogue.shareTokenExpiresAt) {
      const expiryTime = new Date(catalogue.shareTokenExpiresAt);
      if (new Date() > expiryTime) {
        return { error: 'This share link has expired.', status: 410 };
      }
    }

    const catalogueId = catalogue.id;
    const brandId = catalogue.brandId;

    // 2. Validate Items Payload
    const { items = [], couponCode, paymentMethod } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return { error: 'items array is required and cannot be empty', status: 400 };
    }

    const parsedItems = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const pId = (item.productId || item.product_id) ? String(item.productId || item.product_id).trim() : null;
      const vId = (item.variant_id || item.variantId || item.id) ? String(item.variant_id || item.variantId || item.id).trim() : null;
      const qty = parseInt(item.quantity || item.qty, 10);

      if (!pId && !vId) {
        return { error: `Item[${i}] requires variant_id or productId`, status: 400 };
      }
      if (isNaN(qty) || qty <= 0) {
        return { error: `Item[${i}] quantity must be a positive integer greater than 0`, status: 400 };
      }

      parsedItems.push({ productId: pId, variantId: vId, quantity: qty, rawIndex: i });
    }

    // 3. Fetch all Catalogue Products for this catalogue
    const catalogueProducts = await CatalogueProduct.findAll({
      where: { catalogueId },
      include: [
        {
          model: Product,
          as: 'product',
          attributes: ['id', 'product_id', 'title', 'brandId', 'status'],
        },
        {
          model: ProductVariant,
          as: 'variant',
          attributes: ['id', 'variant_id', 'title', 'price', 'mrp', 'sku', 'barcode'],
        },
      ],
    });

    if (catalogueProducts.length === 0) {
      return { error: 'Catalogue has no active products assigned', status: 404 };
    }

    const calculatedItems = [];
    let rawSubtotal = 0;

    for (const reqItem of parsedItems) {
      // Find matching catalogue item by productId or variantId
      let matchedCatProd = catalogueProducts.find((cp) => {
        const prod = cp.product;
        const varnt = cp.variant;

        const reqPid = reqItem.productId;
        const reqVid = reqItem.variantId;

        const matchProd = reqPid
          ? (String(prod?.id) === reqPid || String(prod?.product_id) === reqPid || String(cp.productId) === reqPid)
          : true;

        const matchVar = reqVid
          ? (String(varnt?.id) === reqVid || String(varnt?.variant_id) === reqVid || String(cp.variantId) === reqVid)
          : true;

        return matchProd && matchVar;
      });

      let prod = matchedCatProd?.product || null;
      let varnt = matchedCatProd?.variant || null;

      // Fallback: If searched by variantId / variant_id, query ProductVariant directly if not matched above
      if (!varnt && reqItem.variantId) {
        const fallbackVariant = await ProductVariant.findOne({
          where: {
            [Op.or]: [
              { variant_id: reqItem.variantId },
              { id: isNaN(Number(reqItem.variantId)) ? -1 : Number(reqItem.variantId) },
            ],
            brandId,
          },
          include: [{ model: Product, as: 'product' }],
        });

        if (fallbackVariant) {
          varnt = fallbackVariant;
          prod = fallbackVariant.product || null;

          // Verify that this product or variant is assigned to the catalogue
          const isAssigned = catalogueProducts.some(
            (cp) =>
              String(cp.productId) === String(fallbackVariant.productId) ||
              String(cp.variantId) === String(fallbackVariant.id)
          );

          if (isAssigned) {
            matchedCatProd = { product: prod, variant: varnt };
          } else {
            return {
              error: `Variant '${reqItem.variantId}' is not assigned to this shared catalogue`,
              status: 400,
            };
          }
        }
      }

      if (!prod) {
        return {
          error: `Item with variant_id / productId '${reqItem.variantId || reqItem.productId}' is not available in this shared catalogue`,
          status: 400,
        };
      }

      // Verify brand ownership
      if (prod.brandId !== brandId) {
        return { error: `Product '${prod.title}' does not belong to this brand`, status: 400 };
      }

      // Determine DB Unit Price
      const unitPrice = roundMoney(varnt?.price || prod?.price || 0);
      const fallbackPrice = roundMoney(varnt?.mrp || prod?.mrp || 0);
      const finalUnitPrice = unitPrice > 0 ? unitPrice : (fallbackPrice > 0 ? fallbackPrice : 0);

      const itemSubtotal = roundMoney(finalUnitPrice * reqItem.quantity);
      rawSubtotal += itemSubtotal;

      calculatedItems.push({
        productId: String(prod.id),
        productCode: prod.product_id || String(prod.id),
        productTitle: prod.title,
        variantId: varnt ? String(varnt.id) : null,
        variantCode: varnt?.variant_id || null,
        variantTitle: varnt?.title || null,
        sku: varnt?.sku || null,
        quantity: reqItem.quantity,
        unitPrice: finalUnitPrice,
        subtotal: itemSubtotal,
      });
    }

    const subtotal = roundMoney(rawSubtotal);

    // 4. Fetch Microsite Configuration
    const micrositeConfig = await MicrositeConfig.findOne({ where: { brandId } });

    // 5 & 6. Coupon Validation & Discount Calculation
    let couponObj = null;
    let couponDiscount = 0;

    if (couponCode && typeof couponCode === 'string' && couponCode.trim()) {
      const normalizedCode = couponCode.trim().toUpperCase();
      const coupon = await Coupon.findOne({
        where: { brandId, code: normalizedCode },
      });

      if (!coupon) {
        return { error: `Invalid coupon code '${normalizedCode}'`, status: 400 };
      }
      if (!coupon.isActive) {
        return { error: 'Coupon is inactive', status: 400 };
      }

      const now = new Date();
      if (now < new Date(coupon.startDate)) {
        return { error: 'Coupon is not active yet', status: 400 };
      }
      if (now > new Date(coupon.endDate)) {
        return { error: 'Coupon has expired', status: 400 };
      }
      if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
        return { error: 'Coupon usage limit reached', status: 400 };
      }

      const minOrderVal = Number(coupon.minimumOrderValue || 0);
      if (subtotal < minOrderVal) {
        return {
          error: `Minimum order amount of ₹${minOrderVal} required for coupon '${normalizedCode}'`,
          status: 400,
        };
      }

      // Calculate discount
      let calcDisc = 0;
      const discVal = Number(coupon.discountValue || 0);

      if (coupon.discountType === 'percentage') {
        calcDisc = (subtotal * discVal) / 100;
        if (coupon.maximumDiscount !== null && coupon.maximumDiscount !== undefined) {
          const maxDisc = Number(coupon.maximumDiscount);
          if (calcDisc > maxDisc) calcDisc = maxDisc;
        }
      } else if (coupon.discountType === 'fixed') {
        calcDisc = discVal;
      }

      // Discount cannot exceed subtotal
      couponDiscount = roundMoney(Math.min(calcDisc, subtotal));

      couponObj = {
        applied: true,
        couponId: coupon.id,
        code: coupon.code,
        discountType: coupon.discountType,
        discountValue: discVal,
        discountAmount: couponDiscount,
      };
    }

    const taxableSubtotal = Math.max(0, subtotal - couponDiscount);

    // 7. Tax Calculation
    let taxAmount = 0;
    const taxEnabled = Boolean(micrositeConfig?.tax_enabled ?? false);
    const taxPercentage = Number(micrositeConfig?.tax_percentage || 0);
    const taxInclusive = Boolean(micrositeConfig?.tax_inclusive ?? false);

    if (taxEnabled && taxPercentage > 0) {
      if (taxInclusive) {
        taxAmount = roundMoney(taxableSubtotal - (taxableSubtotal / (1 + (taxPercentage / 100))));
      } else {
        taxAmount = roundMoney((taxableSubtotal * taxPercentage) / 100);
      }
    }

    // 8. Shipping Calculation
    let shippingAmount = 0;
    const shippingEnabled = Boolean(micrositeConfig?.shipping_enabled ?? false);
    const freeShippingThreshold = micrositeConfig?.free_shipping_threshold ? Number(micrositeConfig.free_shipping_threshold) : null;
    const shippingChargeType = micrositeConfig?.shipping_charge_type || 'fixed';
    const shippingChargeVal = Number(micrositeConfig?.shipping_charge || 0);

    if (shippingEnabled) {
      if (freeShippingThreshold !== null && subtotal >= freeShippingThreshold) {
        shippingAmount = 0;
      } else {
        if (shippingChargeType === 'percentage') {
          shippingAmount = roundMoney((taxableSubtotal * shippingChargeVal) / 100);
        } else {
          shippingAmount = roundMoney(shippingChargeVal);
        }
      }
    }

    // 9. Handling Charge
    let handlingAmount = 0;
    if (micrositeConfig?.handling_charge_enabled) {
      const val = Number(micrositeConfig.handling_charge || 0);
      if (micrositeConfig.handling_charge_type === 'percentage') {
        handlingAmount = roundMoney((taxableSubtotal * val) / 100);
      } else {
        handlingAmount = roundMoney(val);
      }
    }

    // 10. Packaging Charge
    let packagingAmount = 0;
    if (micrositeConfig?.packaging_charge_enabled) {
      const val = Number(micrositeConfig.packaging_charge || 0);
      if (micrositeConfig.packaging_charge_type === 'percentage') {
        packagingAmount = roundMoney((taxableSubtotal * val) / 100);
      } else {
        packagingAmount = roundMoney(val);
      }
    }

    // 11. Platform Fee
    let platformFeeAmount = 0;
    if (micrositeConfig?.platform_fee_enabled) {
      const val = Number(micrositeConfig.platform_fee || 0);
      if (micrositeConfig.platform_fee_type === 'percentage') {
        platformFeeAmount = roundMoney((taxableSubtotal * val) / 100);
      } else {
        platformFeeAmount = roundMoney(val);
      }
    }

    // 12. Convenience Fee
    let convenienceFeeAmount = 0;
    if (micrositeConfig?.convenience_fee_enabled) {
      const val = Number(micrositeConfig.convenience_fee || 0);
      if (micrositeConfig.convenience_fee_type === 'percentage') {
        convenienceFeeAmount = roundMoney((taxableSubtotal * val) / 100);
      } else {
        convenienceFeeAmount = roundMoney(val);
      }
    }

    // 13. COD Charge
    let codAmount = 0;
    const isCodPayment = String(paymentMethod || '').toUpperCase() === 'COD';
    if (isCodPayment && micrositeConfig?.cod_enabled) {
      const val = Number(micrositeConfig.cod_charge || 0);
      if (micrositeConfig.cod_charge_type === 'percentage') {
        codAmount = roundMoney((taxableSubtotal * val) / 100);
      } else {
        codAmount = roundMoney(val);
      }
    }

    // 14. Final Calculation
    let totalAmount = 0;
    if (taxInclusive) {
      totalAmount = (subtotal - couponDiscount) + shippingAmount + handlingAmount + packagingAmount + platformFeeAmount + convenienceFeeAmount + codAmount;
    } else {
      totalAmount = (subtotal - couponDiscount) + taxAmount + shippingAmount + handlingAmount + packagingAmount + platformFeeAmount + convenienceFeeAmount + codAmount;
    }

    totalAmount = Math.max(0, roundMoney(totalAmount));

    // 15. Payment Options
    const fullPaymentEnabled = Boolean(micrositeConfig?.full_payment_enabled ?? true);
    const fullPaymentAmount = totalAmount;

    const partialPaymentEnabled = Boolean(micrositeConfig?.partial_payment_enabled ?? true);
    let partialPaymentAmount = totalAmount;

    if (partialPaymentEnabled) {
      if (micrositeConfig?.partial_payment_type === 'fixed') {
        partialPaymentAmount = roundMoney(Number(micrositeConfig.partial_payment_fixed_amount || 0));
      } else {
        const pct = Number(micrositeConfig?.partial_payment_percentage || 100);
        partialPaymentAmount = roundMoney((totalAmount * pct) / 100);
      }
      partialPaymentAmount = Math.min(partialPaymentAmount, totalAmount);
    }

    const remainingPayableAmount = partialPaymentEnabled
      ? roundMoney(Math.max(0, totalAmount - partialPaymentAmount))
      : 0;

    // Detailed Charges Breakdown
    const charges = {
      // subtotal,
      // discount: couponDiscount,
      tax: {
        status: taxEnabled,
        type: taxInclusive ? 'inclusive' : 'exclusive',
        percentage: taxPercentage,
        amount: taxAmount,
      },
      shipping: {
        status: shippingEnabled,
        type: shippingChargeType,
        charge: shippingChargeVal,
        freeShippingThreshold,
        amount: shippingAmount,
      },
      handlingCharge: {
        status: Boolean(micrositeConfig?.handling_charge_enabled),
        type: micrositeConfig?.handling_charge_type || 'fixed',
        value: Number(micrositeConfig?.handling_charge || 0),
        amount: handlingAmount,
      },
      packagingCharge: {
        status: Boolean(micrositeConfig?.packaging_charge_enabled),
        type: micrositeConfig?.packaging_charge_type || 'fixed',
        value: Number(micrositeConfig?.packaging_charge || 0),
        amount: packagingAmount,
      },
      platformFee: {
        status: Boolean(micrositeConfig?.platform_fee_enabled),
        type: micrositeConfig?.platform_fee_type || 'fixed',
        value: Number(micrositeConfig?.platform_fee || 0),
        amount: platformFeeAmount,
      },
      convenienceFee: {
        status: Boolean(micrositeConfig?.convenience_fee_enabled),
        type: micrositeConfig?.convenience_fee_type || 'fixed',
        value: Number(micrositeConfig?.convenience_fee || 0),
        amount: convenienceFeeAmount,
      },
      codCharge: {
        status: Boolean(micrositeConfig?.cod_enabled && isCodPayment),
        type: micrositeConfig?.cod_charge_type || 'fixed',
        value: Number(micrositeConfig?.cod_charge || 0),
        amount: codAmount,
      },
      // totalAmount,
    };

    // 16 & 17. Generate Quote ID & Store in Database (Atomic Transaction)
    const quoteId = `QUOTE_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const configSnapshot = micrositeConfig ? micrositeConfig.toJSON() : null;

    const transaction = await sequelize.transaction();
    try {
      await CartQuote.create(
        {
          quoteId,
          catalogueId,
          brandId,
          shareToken: cleanToken,
          couponId: couponObj?.couponId || null,
          couponCode: couponObj?.code || null,
          items: calculatedItems,
          subtotal,
          discount: couponDiscount,
          tax: taxAmount,
          shipping: shippingAmount,
          handlingCharge: handlingAmount,
          packagingCharge: packagingAmount,
          platformFee: platformFeeAmount,
          convenienceFee: convenienceFeeAmount,
          codCharge: codAmount,
          totalAmount,
          fullPaymentAmount,
          partialPaymentAmount,
          configSnapshot,
          paymentMethod: paymentMethod || null,
          expiresAt,
        },
        { transaction }
      );

      await transaction.commit();
    } catch (err) {
      await transaction.rollback();
      console.error('[CartQuote Creation Error]', err);
      throw err;
    }

    // 18. Response Payload
    return {
      data: {
        quoteId,
        catalogueId,
        brandId,
        items: calculatedItems,
        charges,
        coupon: couponObj || { applied: false, code: null, discountAmount: 0 },
        payment: {
          subtotal,
          fullPaymentEnabled,
          fullPaymentAmount,
          partialPaymentEnabled,
          partialPaymentType: micrositeConfig?.partial_payment_type || 'percentage',
          partialPaymentValue: micrositeConfig?.partial_payment_type === 'fixed'
            ? Number(micrositeConfig?.partial_payment_fixed_amount || 0)
            : Number(micrositeConfig?.partial_payment_percentage || 100),
          partialPaymentAmount,
          remainingPayableAmount,
        },
        expiresAt,
      },
    };
  }

  /**
   * GET CART QUOTE BY QUOTE ID
   * GET /api/customer/microsite/cart/quote/:quoteId
   */
  static async getQuoteById(quoteId) {
    if (!quoteId || typeof quoteId !== 'string' || !quoteId.trim()) {
      return { error: 'quoteId is required', status: 400 };
    }

    const quote = await CartQuote.findOne({
      where: { quoteId: quoteId.trim() },
    });

    if (!quote) {
      return { error: 'Quote not found or expired', status: 404 };
    }

    if (quote.expiresAt && new Date() > new Date(quote.expiresAt)) {
      return { error: 'Quote has expired. Please recalculate your cart.', status: 410 };
    }

    return { data: quote };
  }
}
