import { getRedisClient } from './redisClient.js';
import logger from './logger.js';

// Sab services isi ek Redis channel pe publish karte hain.
// api-gateway isko subscribe karke socket.io ke through frontend tak bhejta hai.
export const NOTIFY_CHANNEL = 'app:notifications';

/**
 * ✅ YEH HAI WOH "1 JAGAH SE CALL" WALA FUNCTION.
 * Kisi bhi service/controller se real-time notification bhejni ho to bas
 * isko call karo — baaki sab (socket join, emit, room targeting) automatic
 * ho jaata hai api-gateway mein.
 *
 * Note: Aam tour par tumhe ise manually call karne ki zarurat nahi padegi —
 * `shared/middlewares/notify.js` ka autoNotify middleware create/update/delete
 * routes ke liye ise khud call kar deta hai. Ye function sirf tab use karo
 * jab kisi custom jagah se (jaise cron job, background worker) notification
 * bhejni ho jahan HTTP response nahi hota.
 */
export const publishNotification = async ({
    event,              // e.g. 'appointment:created'
    module,             // e.g. 'Appointments' | 'Roles' | 'Catalogue' | 'Product' | 'Stores'
    action = 'created', // 'created' | 'updated' | 'deleted'
    brandId = null,
    rooms = [],         // extra targeted rooms — e.g. ['user:12', 'store:5']
    data = null,
    title = '',         // short, professional headline shown bold in the UI
    message = '',       // one-line detail — what changed and who did it
    actor = null,        // { id, userType } — jisne action kiya
}) => {
    try {
        const client = await getRedisClient();
        const payload = {
            event,
            module,
            action,
            brandId,
            rooms,
            data,
            title,
            message,
            actor,
            timestamp: new Date().toISOString(),
        };
        await client.publish(NOTIFY_CHANNEL, JSON.stringify(payload));
    } catch (err) {
        // Notification bhejne mein fail hone se asli request kabhi fail nahi honi chahiye
        logger.error('[notifyBus] publish failed:', err.message);
    }
};