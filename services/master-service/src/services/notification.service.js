import { Op } from 'sequelize';
import { Notification } from '../../../../shared/models/index.js';
import { publishNotification } from '../../../../shared/utils/notifyBus.js';
import logger from '../../../../shared/utils/logger.js';

export class EnsNotificationService {

    // ── CREATE NOTIFICATION (Persistent + Live Socket Push) ───────────
    static async createNotification({ module, event, title, message, data = {}, actorId = null, actorEmail = null }) {
        try {
            const notif = await Notification.create({
                module,
                event,
                title,
                message,
                data,
                actorId,
                actorEmail,
            });

            // Real-time live push to ENS room & global
            await publishNotification({
                event: 'ens:notification',
                module,
                action: event,
                brandId: null,
                rooms: ['ens', 'global'],
                data: notif.toJSON(),
                title,
                message,
                actor: actorId ? { id: actorId, email: actorEmail } : null,
            });

            return notif;
        } catch (error) {
            // Notification creation should never break the parent operation
            logger.error('[EnsNotificationService] createNotification error:', error.message);
            return null;
        }
    }

    // ── GET NOTIFICATIONS (with Date Filtering & Pagination) ───────────
    static async getNotifications(query = {}) {
        let {
            page = 1,
            limit = 20,
            dateFilter,
            startDate,
            endDate,
            module,
            isRead,
        } = query;

        page = Math.max(1, Number(page) || 1);
        limit = Math.max(1, Math.min(100, Number(limit) || 20));
        const offset = (page - 1) * limit;

        const whereClause = {};

        // Module filter ('Contact Requests', 'Brands', or custom)
        if (module?.trim()) {
            whereClause.module = module.trim();
        }

        // isRead filter (optional)
        if (isRead !== undefined && isRead !== null && isRead !== '') {
            whereClause.isRead = isRead === 'true' || isRead === true;
        }

        // ── Date Filtering ─────────────────────────────────────────────
        const now = new Date();
        if (dateFilter) {
            const normalizedFilter = dateFilter.trim().toLowerCase();

            if (normalizedFilter === 'today' || normalizedFilter === '1day' || normalizedFilter === '1-day') {
                const startOfToday = new Date(now);
                startOfToday.setHours(0, 0, 0, 0);
                whereClause.createdAt = { [Op.gte]: startOfToday };
            } else if (normalizedFilter === '7-days' || normalizedFilter === '7days' || normalizedFilter === '1week' || normalizedFilter === '1-week') {
                const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
                whereClause.createdAt = { [Op.gte]: sevenDaysAgo };
            } else if (normalizedFilter === '30-days' || normalizedFilter === '30days' || normalizedFilter === '1month' || normalizedFilter === '1-month') {
                const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
                whereClause.createdAt = { [Op.gte]: thirtyDaysAgo };
            } else if (normalizedFilter === 'custom' && startDate && endDate) {
                const start = new Date(startDate);
                start.setHours(0, 0, 0, 0);
                const end = new Date(endDate);
                end.setHours(23, 59, 59, 999);
                whereClause.createdAt = { [Op.between]: [start, end] };
            }
        } else if (startDate && endDate) {
            // Direct custom dates without dateFilter parameter
            const start = new Date(startDate);
            start.setHours(0, 0, 0, 0);
            const end = new Date(endDate);
            end.setHours(23, 59, 59, 999);
            whereClause.createdAt = { [Op.between]: [start, end] };
        }

        const { count, rows } = await Notification.findAndCountAll({
            where: whereClause,
            order: [['createdAt', 'DESC']],
            limit,
            offset,
        });

        // Unread badge count for ENS bell icon
        const unreadCount = await Notification.count({
            where: { isRead: false },
        });

        return {
            total: count,
            unreadCount,
            page,
            limit,
            totalPages: Math.ceil(count / limit),
            data: rows,
        };
    }

    // ── MARK SINGLE NOTIFICATION AS READ ──────────────────────────────
    static async markAsRead(id) {
        const notif = await Notification.findByPk(id);
        if (!notif) return { error: 'Notification not found', status: 404 };

        if (!notif.isRead) {
            await notif.update({ isRead: true, readAt: new Date() });
        }

        return { data: notif };
    }

    // ── MARK ALL AS READ ──────────────────────────────────────────────
    static async markAllAsRead() {
        const [updatedCount] = await Notification.update(
            { isRead: true, readAt: new Date() },
            { where: { isRead: false } }
        );

        return { data: { updatedCount, message: 'All notifications marked as read' } };
    }

    // ── DELETE NOTIFICATION ───────────────────────────────────────────
    static async deleteNotification(id) {
        const notif = await Notification.findByPk(id);
        if (!notif) return { error: 'Notification not found', status: 404 };

        await notif.destroy();
        return { data: { message: 'Notification deleted successfully' } };
    }

    // ── CLEAR ALL NOTIFICATIONS ───────────────────────────────────────
    static async clearAll() {
        const deletedCount = await Notification.destroy({ where: {} });
        return { data: { deletedCount, message: 'All notifications cleared successfully' } };
    }
}
