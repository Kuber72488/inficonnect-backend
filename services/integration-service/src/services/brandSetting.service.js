import { BrandSetting } from '../../../../shared/models/index.js';

export class BrandSettingService {

    // UPSERT — superadmin brand ke liye settings set karega
    // Body: { brandId, smtpHost, smtpPort, smtpSecure, smtpUser, smtpPass, smtpFromName, smtpFromEmail, micrositeBaseUrl }
    static async upsert(body, user) {
        const { brandId } = body;

        if (!brandId) return { error: 'Brand ID is required', status: 400 };

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (body.siteEmail !== undefined && body.siteEmail !== null) {
            if (typeof body.siteEmail === 'string' && body.siteEmail.trim()) {
                if (!emailRegex.test(body.siteEmail.trim())) {
                    return { error: 'Please provide a valid email address.', status: 400 };
                }
            }
        }

        if (body.smtpFromEmail !== undefined && body.smtpFromEmail !== null) {
            if (typeof body.smtpFromEmail === 'string' && body.smtpFromEmail.trim()) {
                if (!emailRegex.test(body.smtpFromEmail.trim())) {
                    return { error: 'Please provide a valid SMTP from-email address.', status: 400 };
                }
            }
        }

        if (body.additionalEmails !== undefined && body.additionalEmails !== null) {
            if (Array.isArray(body.additionalEmails)) {
                for (const em of body.additionalEmails) {
                    if (em && typeof em === 'string' && em.trim()) {
                        if (!emailRegex.test(em.trim())) {
                            return { error: `Invalid email address in additional emails: '${em}'`, status: 400 };
                        }
                    }
                }
            }
        }

        // Validate SMTP Port if provided (must be valid number, typically 25, 465, 587, 2525)
        if (body.smtpPort !== undefined && body.smtpPort !== null && body.smtpPort !== '') {
            const port = Number(body.smtpPort);
            if (isNaN(port) || port <= 0 || port > 65535) {
                return { error: 'SMTP Port must be a valid number between 1 and 65535', status: 400 };
            }
        }

        const fields = [
            'smtpHost', 'smtpPort', 'smtpSecure',
            'smtpUser', 'smtpPass',
            'smtpFromName', 'smtpFromEmail',
            'micrositeBaseUrl',
            'brandName', 'siteLogoUrl', 'pdfFrontPage',
            'siteTitle', 'faviconUrl', 'tagline', 'siteEmail', 'additionalEmails',
            'gatewayName', 'razorpayKeyId', 'razorpayKeySecret',
            'thirdPartyApiUrl', 'thirdPartyApiKey', 'internalApiSecretKey',
            'sidebarBg', 'sidebarText', 'headerBg', 'headerText',
            'primaryButton', 'primaryHover', 'secondaryButton', 'secondaryHover',
        ];

        // Integer fields that should not be empty strings
        const integerFields = ['smtpPort'];

        const updateData = { brandId, updatedBy: user.userId };
        for (const f of fields) {
            if (body[f] !== undefined && body[f] !== null) {
                // Skip empty strings for integer fields
                if (integerFields.includes(f)) {
                    if (body[f] === '' || body[f] === null) {
                        // Skip empty integer fields - don't update them
                        continue;
                    }
                    // Validate and convert to integer
                    const intValue = Number(body[f]);
                    if (isNaN(intValue)) {
                        return { error: `${f} must be a valid number`, status: 400 };
                    }
                    updateData[f] = intValue;
                } else if (typeof body[f] === 'string') {
                    // For string fields, trim but allow empty strings (they will be NULL in DB if column allows)
                    updateData[f] = body[f].trim() || null;
                } else {
                    updateData[f] = body[f];
                }
            }
        }

        const existing = await BrandSetting.findOne({ where: { brandId } });

        if (existing) {
            await existing.update(updateData);
            return { data: existing };
        }

        updateData.createdBy = user.userId;
        const setting = await BrandSetting.create(updateData);
        return { data: setting };
    }

    // GET — brand ki current settings
    static async getByBrandId(brandId) {
        if (!brandId) return { error: 'Brand ID is required', status: 400 };

        const setting = await BrandSetting.findOne({ where: { brandId } });
        if (!setting) return { error: 'No settings found for this brand', status: 404 };

        // smtpPass mask karo response mein
        const data = setting.toJSON();
        if (data.smtpPass) data.smtpPass = '••••••••';
        return { data };
    }

    // DELETE
    static async delete(brandId, user) {
        if (!brandId) return { error: 'Brand ID is required', status: 400 };

        const setting = await BrandSetting.findOne({ where: { brandId } });
        if (!setting) return { error: 'Settings not found', status: 404 };

        await setting.destroy();
        return { success: true };
    }
}