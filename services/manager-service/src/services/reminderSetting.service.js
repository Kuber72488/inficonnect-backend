import { ReminderSetting, Catalogue } from '../../../../shared/models/index.js';

export class ReminderSettingService {

    // ─── UPSERT GLOBAL SETTING ────────────────────────────────────────────
    // Body: { unit, value }
    static async setGlobal(body, req) {
        const { unit, value } = body;
        const { userId: staffId, brandId } = req.user;

        if (!unit || !['minutes', 'days'].includes(unit)) {
            return { error: 'unit can only be "minutes" or "days"', status: 400 };
        }
        if (!value || value <= 0) {
            return { error: 'value must be a positive number', status: 400 };
        }

        const existing = await ReminderSetting.findOne({
            where: { staffId, brandId, catalogueId: null },
        });

        if (existing) {
            await existing.update({ unit, value: Number(value), isActive: true, updatedBy: staffId });
            return { data: existing };
        }

        const setting = await ReminderSetting.create({
            staffId, brandId,
            catalogueId: null,
            unit, value: Number(value),
            isActive: true,
            createdBy: staffId,
            updatedBy: staffId,
        });

        return { data: setting };
    }


    // ─── UPSERT CATALOGUE-LEVEL OVERRIDE ──────────────────────────────────
    // Body: { catalogueId, unit, value }
    static async setCatalogueOverride(body, req) {
        const { catalogueId, unit, value } = body;
        const { userId: staffId, brandId } = req.user;

        if (!catalogueId) return { error: 'catalogueId is required', status: 400 };
        if (!unit || !['minutes', 'days'].includes(unit)) {
            return { error: 'unit can only be "minutes" or "days"', status: 400 };
        }
        if (!value || value <= 0) {
            return { error: 'value must be a positive number', status: 400 };
        }

        const catalogue = await Catalogue.findOne({ where: { id: catalogueId, brandId } });
        if (!catalogue) return { error: 'Catalogue not found or access denied', status: 404 };

        const existing = await ReminderSetting.findOne({
            where: { staffId, brandId, catalogueId: Number(catalogueId) },
        });

        if (existing) {
            await existing.update({ unit, value: Number(value), isActive: true, updatedBy: staffId });
            return { data: existing };
        }

        const setting = await ReminderSetting.create({
            staffId, brandId,
            catalogueId: Number(catalogueId),
            unit, value: Number(value),
            isActive: true,
            createdBy: staffId,
            updatedBy: staffId,
        });

        return { data: setting };
    }

    // ─── GET MY SETTINGS ──────────────────────────────────────────────────
    static async getMySettings(req) {
        const { userId: staffId } = req.user;

        const settings = await ReminderSetting.findAll({
            where: { staffId },
            order: [['catalogueId', 'ASC NULLS FIRST']],
        });

        const global = settings.find(s => s.catalogueId === null) || null;
        const overrides = settings.filter(s => s.catalogueId !== null);

        return { data: { global, overrides } };
    }

    // ─── TOGGLE ACTIVE ────────────────────────────────────────────────────
    static async toggle(id, req) {
        const { userId: staffId } = req.user;

        const setting = await ReminderSetting.findOne({ where: { id, staffId } });
        if (!setting) return { error: 'Setting not found', status: 404 };

        await setting.update({ isActive: !setting.isActive, updatedBy: staffId });
        return { data: setting };
    }

    // ─── DELETE CATALOGUE OVERRIDE ────────────────────────────────────────
    static async deleteOverride(catalogueId, req) {
        const { userId: staffId } = req.user;

        const deleted = await ReminderSetting.destroy({
            where: { staffId, catalogueId },
        });
        if (!deleted) return { error: 'Override not found', status: 404 };
        return { success: true };
    }
}