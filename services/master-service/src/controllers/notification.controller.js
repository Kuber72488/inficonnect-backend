import { EnsNotificationService } from '../services/notification.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const getNotifications = async (req, res) => {
    try {
        const result = await EnsNotificationService.getNotifications(req.query);
        return res.status(statusMaker.success).json(
            successMessage(statusMaker.success, 'Notifications fetched successfully', result)
        );
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const markAsRead = async (req, res) => {
    try {
        const { id } = req.params;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await EnsNotificationService.markAsRead(id);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(
            successMessage(statusMaker.success, 'Notification marked as read', result.data)
        );
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const markAllAsRead = async (req, res) => {
    try {
        const result = await EnsNotificationService.markAllAsRead();
        return res.status(statusMaker.success).json(
            successMessage(statusMaker.success, 'All notifications marked as read', result.data)
        );
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const deleteNotification = async (req, res) => {
    try {
        const { id } = req.params;
        if (!id) return res.status(statusMaker.badRequest).json(successMessage(statusMaker.badRequest, apimessages.missing));

        const result = await EnsNotificationService.deleteNotification(id);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success).json(
            successMessage(statusMaker.success, 'Notification deleted successfully', result.data)
        );
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

export const clearAllNotifications = async (req, res) => {
    try {
        const result = await EnsNotificationService.clearAll();
        return res.status(statusMaker.success).json(
            successMessage(statusMaker.success, 'All notifications cleared successfully', result.data)
        );
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};
