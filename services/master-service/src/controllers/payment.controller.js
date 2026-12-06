import { PaymentService } from '../services/payment.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

// POST /payment/create-order
// When super admin clicks "Buy Plan", creates a Razorpay order
export const createOrder = async (req, res) => {
    try {
        const brandId = req.user?.userId;    // super_admin brand ID
        const parentId = req.user?.parentId;  // ENS user ID (owns Razorpay credentials)
        const userId = req.user?.userId;
        const { planId } = req.body;

        if (!brandId || !planId) {
            return res.status(statusMaker.badRequest)
                .json(successMessage(statusMaker.badRequest, apimessages.missing));
        }

        const result = await PaymentService.createOrder({ planId, brandId, parentId, userId });
        if (result.error) {
            return res.status(result.status).json(successMessage(result.status, result.error));
        }

        return res.status(statusMaker.created)
            .json(successMessage(statusMaker.created, 'Order created successfully', result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// POST /payment/verify
// After frontend payment, Razorpay callback data is received — verify it
export const verifyPayment = async (req, res) => {
    try {
        const brandId = req.user?.userId;
        const parentId = req.user?.parentId;
        const userId = req.user?.userId;
        const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;

        if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
            return res.status(statusMaker.badRequest)
                .json(successMessage(statusMaker.badRequest, apimessages.missing));
        }

        const result = await PaymentService.verifyPayment({
            razorpayOrderId, razorpayPaymentId, razorpaySignature,
            brandId, parentId, userId,
        });

        if (result.error) {
            return res.status(result.status).json(successMessage(result.status, result.error));
        }

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Payment verified successfully', result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /payment/orders
// Fetch all orders for the brand
export const getOrders = async (req, res) => {
    try {
        const brandId = req.user?.userId;
        if (!brandId) {
            return res.status(statusMaker.badRequest)
                .json(successMessage(statusMaker.badRequest, apimessages.missing));
        }

        const result = await PaymentService.getOrders(brandId);
        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// GET /payment/orders/:id
export const getOrderById = async (req, res) => {
    try {
        const brandId = req.user?.userId;
        const { id } = req.query;
        if (!brandId || !id) {
            return res.status(statusMaker.badRequest)
                .json(successMessage(statusMaker.badRequest, apimessages.missing));
        }

        const result = await PaymentService.getOrderById(id, brandId);
        if (result.error) {
            return res.status(result.status).json(successMessage(result.status, result.error));
        }

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, apimessages.fetched, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};