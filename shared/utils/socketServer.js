import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { createClient } from 'redis';
import { NOTIFY_CHANNEL } from './notifyBus.js';
import logger from './logger.js';

/**
 * ✅ SINGLE REAL-TIME HUB — api-gateway ke andar hi chalta hai.
 * Baaki saari services (customer, manager, rbac, catalogue, integration, ...)
 * ko socket.io se koi lena dena nahi — wo bas Redis pe publish karte hain
 * (autoNotify middleware ke through), aur yeh gateway subscribe karke
 * connected frontend clients tak forward kar deta hai.
 *
 * Frontend join hota hai in rooms mein (login ke time JWT ke basis pe):
 *   - `brand:{brandId}`   → us brand ke sabhi logged-in users
 *   - `user:{userId}`     → sirf uss specific user ke liye
 *   - `role:{userType}:{brandId}` → jaise 'admin', 'manager', 'staff'
 */
export const initSocketServer = (httpServer, { allowedOrigins = [] } = {}) => {
    const io = new Server(httpServer, {
        cors: {
            origin: (origin, callback) => {
                if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
                return callback(new Error('Socket CORS: origin not allowed'));
            },
            credentials: true,
        },
    });

    // ── AUTH — connection ke time JWT verify karke rooms join karwao ───────
    io.use((socket, next) => {
        try {
            const token =
                socket.handshake.auth?.token ||
                socket.handshake.query?.token ||
                socket.handshake.headers?.authorization?.split(' ')[1];

            if (!token) return next(); // Public/anonymous socket — sirf public events milenge

            const payload = jwt.verify(token, process.env.JWT_SECRET);
            socket.user = payload; // { userId, userType, brandId, ... }
            next();
        } catch (err) {
            logger.warn('[Socket] Invalid token on connect:', err.message);
            next(); // Reject nahi karte — bas authenticated rooms nahi milenge
        }
    });

    io.on('connection', (socket) => {
        const user = socket.user;
        if (user?.brandId) socket.join(`brand:${user.brandId}`);
        if (user?.userId) socket.join(`user:${user.userId}`);
        if (user?.userType && user?.brandId) socket.join(`role:${user.userType}:${user.brandId}`);
        if (user?.userType === 'ens') socket.join('ens');

        logger.info(`[Socket] Connected ${socket.id}${user ? ` (user:${user.userId})` : ' (anonymous)'}`);

        socket.on('disconnect', () => {
            logger.info(`[Socket] Disconnected ${socket.id}`);
        });
    });

    // ── REDIS SUBSCRIBER — har service se aane wale notifications relay karo ─
    logger.info(
        `[Socket:Redis] Connecting → host=${process.env.REDIS_HOST} port=${process.env.REDIS_PORT} username=${process.env.REDIS_USERNAME || '(none)'} password=${process.env.REDIS_PASSWORD ? `set (${process.env.REDIS_PASSWORD.length} chars)` : '(none)'}`
    );

    const subscriber = createClient({
        socket: {
            host: process.env.REDIS_HOST || '127.0.0.1',
            port: parseInt(process.env.REDIS_PORT) || 6379,
            reconnectStrategy: (retries) => {
                // ❗ WRONGPASS/NOAUTH jaisi auth errors kabhi apne aap theek nahi hoti —
                // retry karte rehna sirf logs spam karta hai. 5 attempts ke baad ruk jao.
                if (retries > 5) {
                    logger.error('[Socket:Redis] Giving up after 5 failed attempts — check REDIS_HOST/USERNAME/PASSWORD in .env');
                    return new Error('Redis: too many failed connection attempts');
                }
                return Math.min(retries * 200, 2000);
            },
        },
        username: process.env.REDIS_USERNAME || undefined,
        password: process.env.REDIS_PASSWORD || undefined,
    });

    subscriber.on('error', (err) => logger.error('[Socket:Redis] Error:', err.message));

    (async () => {
        try {
            await subscriber.connect();
            await subscriber.subscribe(NOTIFY_CHANNEL, (message) => {
                try {
                    const payload = JSON.parse(message);
                    const { event, brandId, rooms = [] } = payload;

                    // Ek hi emit mein saare target rooms — socket.io ek socket ko ek hi baar
                    // bhejta hai, chahe wo kitne rooms mein ho (pehle alag emit se duplicate aata tha)
                    const targets = new Set(rooms);
                    if (brandId) targets.add(`brand:${brandId}`);
                    // brandId aur rooms dono na ho to koi bhi listener miss na ho,
                    // isliye ek global fallback room bhi hai (jaise ENS/super-admin dashboards)
                    if (!brandId && rooms.length === 0) targets.add('global');
                    if (targets.size > 0) {
                        let emitter = io;
                        targets.forEach((room) => { emitter = emitter.to(room); });
                        emitter.emit(event, payload);
                    }
                } catch (err) {
                    logger.error('[Socket:Redis] Failed to relay message:', err.message);
                }
            });
            logger.info('[Socket] Subscribed to Redis channel: ' + NOTIFY_CHANNEL);
        } catch (err) {
            // ✅ Redis auth/connection fail hone se poori api-gateway process crash
            // nahi honi chahiye — real-time notifications bas kaam nahi karengi,
            // baaki API routes normally chalte rahenge.
            logger.error('[Socket:Redis] Could not connect/subscribe — real-time notifications disabled:', err.message);
        }
    })();

    return io;
};