import { CheckoutService } from '../services/checkout.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

export const checkout = async (req, res) => {
    try {
        const { token } = req.body;
        if (!token) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token required hai'));

        const result = await CheckoutService.checkout(req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, result.message, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// POST /api/customer/checkout/buyNow
// body: { token, items: [{variantId, quantity?}], shippingAddress?, billingAddress?, note? }
// (ya backward-compatible single: { token, variantId, quantity? })
// Cart skip — ek ya multiple products ka seedha COD order ban jaata hai.
export const buyNow = async (req, res) => {
    try {
        const { token, variantId, items } = req.body;
        if (!token) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token required hai'));
        if (!variantId && (!Array.isArray(items) || !items.length)) {
            return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'items array (ya variantId) required hai'));
        }

        const result = await CheckoutService.buyNow(req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.created).json(successMessage(statusMaker.created, result.message, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};