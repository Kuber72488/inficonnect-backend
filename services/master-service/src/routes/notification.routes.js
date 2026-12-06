import { Router } from 'express';
import {
    getNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAllNotifications,
} from '../controllers/notification.controller.js';
import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

// Only ENS level admin can access platform notifications
router.get('/notifications', authenticate, authorize('ens'), getNotifications);
router.patch('/notifications/mark-all-read', authenticate, authorize('ens'), markAllAsRead);
router.patch('/notifications/:id/read', authenticate, authorize('ens'), markAsRead);
router.delete('/notifications/clear-all', authenticate, authorize('ens'), clearAllNotifications);
router.delete('/notifications/:id', authenticate, authorize('ens'), deleteNotification);

export default router;
