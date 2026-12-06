import { notifyRules } from '../config/notifyRules.js';
import { publishNotification } from '../utils/notifyBus.js';
import logger from '../utils/logger.js';

// ─────────────────────────────────────────────────────────────────────────
// ✅ AUTO-NOTIFY MIDDLEWARE
// Har service ke index.js mein sirf EK LINE add karni hai:
//     app.use(autoNotify);
// Isse KISI bhi controller/route file ko chhedne ki zarurat nahi —
// jo bhi request `shared/config/notifyRules.js` mein defined kisi rule se
// match karti hai aur successfully complete hoti hai, uska notification
// khud-ba-khud Redis pe publish ho jaata hai (aur api-gateway se socket
// clients tak forward ho jaata hai).
// ─────────────────────────────────────────────────────────────────────────
export const autoNotify = (req, res, next) => {
    const originalJson = res.json.bind(res);

    res.json = (body) => {
        // Pehle asli response bhej do — notification usko block/delay nahi karega
        const result = originalJson(body);

        try {
            const isSuccess = body && body.success === true && [200, 201].includes(body.statusCode);
            if (isSuccess) {
                const rule = notifyRules.find(
                    (r) => r.method === req.method && r.urlPattern.test(req.originalUrl)
                );

                if (rule) {
                    const data = body.data || null;
                    const brandId =
                        data?.brandId || req.user?.brandId || req.body?.brandId || req.query?.brandId || null;

                    // Extra targeted rooms — jis staff/store se related hai usko bhi seedha bhej do
                    const rooms = [];
                    if (data?.staffId) rooms.push(`user:${data.staffId}`);
                    if (data?.managerId) rooms.push(`user:${data.managerId}`);
                    if (data?.storeId) rooms.push(`store:${data.storeId}`);

                    // ✅ Debug log — confirm karo ki ye code chal raha hai aur rule match ho raha hai.
                    // Agar ye log gateway/service ke terminal mein nahi dikh raha, matlab ya to
                    // deploy nahi hua naya code, ya request kisi purani/dusri instance pe ja rahi hai.
                    logger.info(`[autoNotify] matched "${rule.event}" for ${req.method} ${req.originalUrl} → brandId=${brandId}`);

                    publishNotification({
                        event: rule.event,
                        module: rule.module,
                        action: rule.event.split(':')[1] || 'created',
                        brandId,
                        rooms,
                        data,
                        title: rule.title ? rule.title(data, req) : rule.module,
                        message: rule.message(data, req),
                        actor: req.user ? { id: req.user.userId, userType: req.user.userType } : null,
                    });
                }
            }
        } catch (err) {
            // Notification logic kabhi bhi asli API response ko crash nahi karni chahiye
            logger.error('[autoNotify] failed:', err.message);
        }

        return result;
    };

    next();
};