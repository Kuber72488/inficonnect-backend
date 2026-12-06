import { BrandSetting } from '../../../../shared/models/index.js'
import { getRedisClient } from '../../../../shared/utils/redisClient.js';

const CACHE_TTL = 30;

export class SettingsService {

    static async get(brandId) {
        const cacheKey = `settings:${brandId}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT (Redis)' : '❌ MISS (DB)');
        if (cached) return JSON.parse(cached);

        const setting = await BrandSetting.findOne({ where: { brandId } });
        if (setting) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(setting));
        return setting;
    }

    static async create(brandId, parentId, body, userId) {
        const existing = await BrandSetting.findOne({ where: { brandId } });
        if (existing) return { error: 'Settings already exist for this brand', status: 409 };

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (body.siteEmail !== undefined && body.siteEmail !== null) {
            if (typeof body.siteEmail === 'string' && body.siteEmail.trim() && !emailRegex.test(body.siteEmail.trim())) {
                return { error: 'Please provide a valid email address.', status: 400 };
            }
        }
        if (body.additionalEmails !== undefined && body.additionalEmails !== null) {
            if (Array.isArray(body.additionalEmails)) {
                for (const em of body.additionalEmails) {
                    if (em && typeof em === 'string' && em.trim() && !emailRegex.test(em.trim())) {
                        return { error: `Invalid email address in additional emails: '${em}'`, status: 400 };
                    }
                }
            }
        }

        const setting = await BrandSetting.create({
            brandId,
            parentId,
            brandName: body.brandName,
            siteLogoUrl: body.siteLogoUrl,
            siteTitle: body.siteTitle,
            faviconUrl: body.faviconUrl,
            tagline: body.tagline,
            siteEmail: typeof body.siteEmail === 'string' ? body.siteEmail.trim() : body.siteEmail,
            additionalEmails: body.additionalEmails || [],
            gatewayName: body.gatewayName,
            razorpayKeyId: body.razorpayKeyId,
            razorpayKeySecret: body.razorpayKeySecret,
            thirdPartyApiUrl: body.thirdPartyApiUrl,
            thirdPartyApiKey: body.thirdPartyApiKey,
            internalApiSecretKey: body.internalApiSecretKey,
            sidebarBg: body.sidebarBg,
            sidebarText: body.sidebarText,
            headerBg: body.headerBg,
            headerText: body.headerText,
            primaryButton: body.primaryButton,
            primaryHover: body.primaryHover,
            secondaryButton: body.secondaryButton,
            secondaryHover: body.secondaryHover,
            createdBy: userId,
            updatedBy: userId,
        });

        return { data: setting };
    }

    static async update(brandId, body, userId) {
        const setting = await BrandSetting.findOne({ where: { brandId } });
        if (!setting) return { error: 'Settings not found', status: 404 };

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (body.siteEmail !== undefined && body.siteEmail !== null) {
            if (typeof body.siteEmail === 'string' && body.siteEmail.trim() && !emailRegex.test(body.siteEmail.trim())) {
                return { error: 'Please provide a valid email address.', status: 400 };
            }
        }
        if (body.additionalEmails !== undefined && body.additionalEmails !== null) {
            if (Array.isArray(body.additionalEmails)) {
                for (const em of body.additionalEmails) {
                    if (em && typeof em === 'string' && em.trim() && !emailRegex.test(em.trim())) {
                        return { error: `Invalid email address in additional emails: '${em}'`, status: 400 };
                    }
                }
            }
        }

        const fields = [
            'brandName', 'siteLogoUrl', 'siteTitle', 'faviconUrl', 'tagline',
            'siteEmail', 'additionalEmails', 'gatewayName', 'razorpayKeyId',
            'razorpayKeySecret', 'thirdPartyApiUrl', 'thirdPartyApiKey',
            'internalApiSecretKey', 'sidebarBg', 'sidebarText', 'headerBg',
            'headerText', 'primaryButton', 'primaryHover', 'secondaryButton', 'secondaryHover',
        ];

        const updates = { updatedBy: userId };
        fields.forEach(f => {
            if (body[f] !== undefined) {
                updates[f] = typeof body[f] === 'string' ? body[f].trim() : body[f];
            }
        });

        await BrandSetting.update(updates, { where: { brandId } });

        // Cache invalidate
        const redisClient = await getRedisClient();
        await redisClient.del(`settings:${brandId}`);

        const updated = await BrandSetting.findOne({ where: { brandId } });
        return { data: updated };
    }
}