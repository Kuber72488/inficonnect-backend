import { WishlistService } from '../services/wishlist.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

export const addToWishlist = async (req, res) => {
    try {
        const { token, variantId, variantIds } = req.body;
        const hasSingle = !!variantId;
        const hasBulk = Array.isArray(variantIds) && variantIds.length > 0;

        if (!token || (!hasSingle && !hasBulk)) {
            return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token aur variantId (ya variantIds array) required hai'));
        }
        const result = await WishlistService.add(req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, result.message, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const removeFromWishlist = async (req, res) => {
    try {
        const { token, variantId } = req.body;
        if (!token || !variantId) {
            return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token aur variantId required hai'));
        }
        const result = await WishlistService.remove(req.body);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, result.message, result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getWishlist = async (req, res) => {
    try {
        const { token } = req.query;
        if (!token) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token required hai'));

        const result = await WishlistService.get(req.query);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Wishlist fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};