import { Notification } from '../models/index.js';
import { publishNotification } from './notifyBus.js';
import logger from './logger.js';

/**
 * Creates a persistent notification for ENS Platform Dashboard and emits real-time socket event
 */
export const createEnsNotification = async ({
    module,
    event,
    title,
    message,
    data = {},
    actorId = null,
    actorEmail = null,
}) => {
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

        // Real-time live push to ENS room & global room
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
    } catch (err) {
        logger.error('[createEnsNotification] failed:', err.message);
        return null;
    }
};
