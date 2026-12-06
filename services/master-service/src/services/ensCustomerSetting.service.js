import { EnsCustomerSetting } from '../../../../shared/models/index.js';

export class EnsCustomerSettingService {

    // ── UPSERT SETTING (Only ENS) ─────────────────────────────────────────
    // Body: { fullCustomerDetails } or { userType, fullCustomerDetails }
    static async upsertSetting(body, user) {
        const userId = user?.userId || null;
        let userType = body?.userType || user?.userType || 'ens';

        if (typeof userType !== 'string' || !userType.trim()) {
            userType = 'ens';
        }
        userType = userType.trim().toLowerCase();

        if (body?.fullCustomerDetails === undefined) {
            return { error: 'fullCustomerDetails boolean field is required', status: 400 };
        }

        const toggleValue = Boolean(body.fullCustomerDetails);

        const [setting, created] = await EnsCustomerSetting.findOrCreate({
            where: { userType },
            defaults: {
                userType,
                fullCustomerDetails: toggleValue,
                createdBy: userId,
                updatedBy: userId,
            },
        });

        if (!created) {
            await setting.update({
                fullCustomerDetails: toggleValue,
                updatedBy: userId,
            });
        }

        return { data: setting };
    }

    // ── GET SETTINGS (Public — NO AUTH) ──────────────────────────────────
    // Query: optional ?userType=ens
    static async getSettings(query = {}) {
        let { userType } = query || {};

        if (userType && typeof userType === 'string' && userType.trim()) {
            userType = userType.trim().toLowerCase();
            const setting = await EnsCustomerSetting.findOne({
                where: { userType },
            });

            if (setting) {
                return { data: setting };
            }

            return {
                data: {
                    userType,
                    fullCustomerDetails: true,
                    isDefault: true,
                },
            };
        }

        // Return the primary ENS setting if no userType specified
        const ensSetting = await EnsCustomerSetting.findOne({
            where: { userType: 'ens' },
        });

        if (ensSetting) {
            return { data: ensSetting };
        }

        const firstSetting = await EnsCustomerSetting.findOne({
            order: [['id', 'ASC']],
        });

        return {
            data: firstSetting || {
                userType: 'ens',
                fullCustomerDetails: true,
                isDefault: true,
            },
        };
    }
}
