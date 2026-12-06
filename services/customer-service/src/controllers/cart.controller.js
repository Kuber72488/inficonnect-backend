import { CartService } from '../services/cart.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

export const addToCart = async (req, res) => {
    try {
        const { token, variantId, items } = req.body;
        const hasSingle = !!variantId;
        const hasBulk = Array.isArray(items) && items.length > 0;

        if (!token || (!hasSingle && !hasBulk)) {
            return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token aur variantId (ya items array) required hai'));
        }
        const result = await CartService.add(req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, result.message, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const removeFromCart = async (req, res) => {
    try {
        const { token, variantId } = req.body;
        if (!token || !variantId) {
            return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token aur variantId required hai'));
        }
        const result = await CartService.remove(req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, result.message, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const updateCartItem = async (req, res) => {
    try {
        const { token, variantId } = req.body;
        if (!token || !variantId) {
            return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token aur variantId required hai'));
        }
        const result = await CartService.update(req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, result.message, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getCart = async (req, res) => {
    try {
        const { token } = req.query;
        if (!token) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token required hai'));

        const result = await CartService.get(req.query);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Cart fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};