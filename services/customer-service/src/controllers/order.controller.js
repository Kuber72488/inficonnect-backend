import { OrderService } from '../services/order.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

export const getAllOrders = async (req, res) => {
    try {
        const { token } = req.query;
        if (!token) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token required hai'));

        const result = await OrderService.getAll(req.query);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Orders fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getOrderById = async (req, res) => {
    try {
        const { orderId, token } = req.query;
        if (!token) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, 'token required hai'));

        const result = await OrderService.getById(orderId, req.query);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Order fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// ═══════════════════════════════════════════════════════════════════════
// BRAND-STAFF ORDER MANAGEMENT (authenticated) — GET /api/customer/orders,
// GET /api/customer/orders/:id, PUT /api/customer/orders/:id. Separate from
// the customer-token flow above.
// ═══════════════════════════════════════════════════════════════════════

export const getAllOrdersForBrand = async (req, res) => {
    try {
        const result = await OrderService.getAllForBrand(req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Orders fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const getOrderByIdForBrand = async (req, res) => {
    try {
        const result = await OrderService.getByIdForBrand(req.params.id, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Order fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const updateOrderStatus = async (req, res) => {
    try {
        const result = await OrderService.updateStatus(req.params.id, req.body, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Order status updated successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// DELETE /api/customer/orders/:id — only CANCELLED orders can be deleted
export const deleteOrder = async (req, res) => {
    try {
        const result = await OrderService.deleteOrder(req.params.id, req);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, 'Order deleted successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};