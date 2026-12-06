import { CatalogueNote, NoteConfiguration } from '../../../../shared/models/index.js';

export class CatalogueNoteService {

    // ─────────────────────────────────────────────────────────────────────
    // CREATE
    // ─────────────────────────────────────────────────────────────────────
    static async create(body, req) {
        const { title, content, isDefault = false } = body;
        const { userId, brandId } = req.user;

        if (!title?.trim()) return { error: 'Title is required', status: 400 };
        if (!content?.trim()) return { error: 'Content is required', status: 400 };

        // agar naya note default banana hai toh purana default hata do
        if (isDefault) {
            await CatalogueNote.update(
                { isDefault: false },
                { where: { brandId, isDefault: true } }
            );
        }

        const note = await CatalogueNote.create({
            title: title.trim(),
            content: content.trim(),
            isDefault,
            brandId,
            createdBy: userId,
            updatedBy: userId,
        });

        return { data: note };
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET ALL
    // ─────────────────────────────────────────────────────────────────────
    static async getAll(req) {
        const { brandId } = req.user;

        const notes = await CatalogueNote.findAll({
            where: { brandId },
            order: [['isDefault', 'DESC'], ['createdAt', 'DESC']],
        });

        return { data: notes };
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET BY ID
    // ─────────────────────────────────────────────────────────────────────
    static async getById(id, req) {
        const { brandId } = req.user;

        const note = await CatalogueNote.findOne({ where: { id, brandId } });
        if (!note) return { error: 'Note not found', status: 404 };

        return { data: note };
    }

    // ─────────────────────────────────────────────────────────────────────
    // UPDATE
    // ─────────────────────────────────────────────────────────────────────
    static async update(id, body, req) {
        const { title, content, isDefault } = body;
        const { userId, brandId } = req.user;

        const note = await CatalogueNote.findOne({ where: { id, brandId } });
        if (!note) return { error: 'Note not found', status: 404 };

        // agar is note ko default banana hai toh pehle purana default hata do
        if (isDefault === true) {
            await CatalogueNote.update(
                { isDefault: false },
                { where: { brandId, isDefault: true } }
            );
        }

        await note.update({
            ...(title?.trim() && { title: title.trim() }),
            ...(content?.trim() && { content: content.trim() }),
            ...(isDefault !== undefined && { isDefault }),
            updatedBy: userId,
        });

        return { data: note };
    }

    // ─────────────────────────────────────────────────────────────────────
    // DELETE
    // ─────────────────────────────────────────────────────────────────────
    static async delete(id, req) {
        const { brandId } = req.user;

        const note = await CatalogueNote.findOne({ where: { id, brandId } });
        if (!note) return { error: 'Note not found', status: 404 };

        await note.destroy();
        return { data: { message: 'Note deleted successfully' } };
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET DEFAULT — catalogue create me use hoga
    // ─────────────────────────────────────────────────────────────────────
    static async getDefault(brandId) {
        const note = await CatalogueNote.findOne({
            where: { brandId, isDefault: true },
        });
        return note;
    }

    // ─────────────────────────────────────────────────────────────────────
    // NOTE CONFIGURATION (isNoteEditable)
    // ─────────────────────────────────────────────────────────────────────
    static async getConfiguration(req) {
        const { brandId } = req.user;
        let config = await NoteConfiguration.findOne({ where: { brandId } });
        if (!config) {
            config = { brandId, isNoteEditable: false };
        }
        return { data: config };
    }

    static async updateConfiguration(body, req) {
        const { brandId, userId, userType } = req.user;

        if (userType !== 'super_admin' && userType !== 'ens') {
            return { error: 'Access denied: Only super_admin or ens can modify note configuration', status: 403 };
        }

        const { isNoteEditable } = body;
        if (isNoteEditable === undefined || typeof isNoteEditable !== 'boolean') {
            return { error: 'isNoteEditable (boolean) is required in request body', status: 400 };
        }

        let config = await NoteConfiguration.findOne({ where: { brandId } });
        if (config) {
            config.isNoteEditable = isNoteEditable;
            config.updatedBy = userId;
            await config.save();
        } else {
            config = await NoteConfiguration.create({
                brandId,
                isNoteEditable,
                createdBy: userId,
                updatedBy: userId,
            });
        }

        return { data: config };
    }
}
