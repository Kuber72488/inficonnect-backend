import { Op } from 'sequelize';
import PDFDocument from 'pdfkit';
import { EnsPdf, EnsPdfBrandPush, User } from '../../../../shared/models/index.js';
import { uploadPdfToCloudinary } from '../config/cloudinary.js';

// ── PDF rendering ───────────────────────────────────────────────────────
// When ENS edits style (backgroundColor, textColor, textSize), entire PDF regenerates from scratch
// This makes it an "editable" PDF, not a static uploaded file
function renderPdfBuffer({ title, content, backgroundColor, textColor, textSize }) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ size: 'A4', margin: 50 });
        const chunks = [];
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        // Full-page background color
        doc.rect(0, 0, doc.page.width, doc.page.height).fill(backgroundColor || '#FFFFFF');

        // Title
        doc.fillColor(textColor || '#000000')
            .fontSize((textSize || 12) + 8)
            .text(title || '', { align: 'center' });
        doc.moveDown(1.5);

        // Body content
        doc.fillColor(textColor || '#000000')
            .fontSize(textSize || 12)
            .text(content || '', { align: 'left' });

        doc.end();
    });
}

async function generateAndUpload(pdfData) {
    const buffer = await renderPdfBuffer(pdfData);
    const uploaded = await uploadPdfToCloudinary(buffer, `ens-pdfs/${pdfData.ensId}`);
    return uploaded.secure_url || uploaded.url;
}

// ── base64 content decoding ──────────────────────────────────────────────
// Client (Postman/frontend) content ko base64 encode karke bhejta hai —
// isse JSON body me raw newlines/quotes ki wajah se invalid-JSON error
// nahi aata (JSX/HTML jaisa complex content bhi safe reh jaata hai).
// Agar value valid base64 nahi hai (plain text seedha bheja gaya), to
// usse as-is treat kar liya jaata hai — backward compatible rehta hai.
function decodeContent(raw) {
    if (raw === undefined || raw === null || raw === '') return raw;
    if (typeof raw !== 'string') return raw;

    try {
        const decoded = Buffer.from(raw, 'base64').toString('utf8');
        const reEncoded = Buffer.from(decoded, 'utf8').toString('base64');
        // round-trip match (padding ignore karke) => ye sach me base64 tha
        if (reEncoded.replace(/=+$/, '') === raw.replace(/=+$/, '')) {
            return decoded;
        }
        return raw; // base64 nahi tha, plain text hi maano
    } catch {
        return raw;
    }
}

export class EnsPdfService {

    // ── List all pdfs owned by an ens ────────────────────────────────
    static async getAll(ensId) {
        const rows = await EnsPdf.findAll({
            where: { ensId },
            order: [['createdAt', 'DESC']],
            include: [{ model: EnsPdfBrandPush, as: 'pushes', attributes: ['id', 'brandId', 'pushedAt'] }],
        });
        return { data: rows };
    }

    // ── Single pdf detail (with brands it's pushed to) ───────────────
    static async getById(id, ensId) {
        const pdf = await EnsPdf.findOne({
            where: { id, ensId },
            include: [{
                model: EnsPdfBrandPush,
                as: 'pushes',
                include: [{ model: User, as: 'brand', attributes: ['id', 'name', 'email'] }],
            }],
        });
        if (!pdf) return { error: 'PDF not found', status: 404 };
        return { data: pdf };
    }

    // ── Create a new pdf (title + content + optional style) ─────────
    static async create(ensId, body, userId) {
        if (!body.title || typeof body.title !== 'string' || !body.title.trim()) {
            return { error: 'Title is required', status: 400 };
        }

        const payload = {
            ensId,
            title: body.title.trim(),
            content: decodeContent(body.content) || '',
            backgroundColor: body.backgroundColor || '#FFFFFF',
            textColor: body.textColor || '#000000',
            textSize: body.textSize ? Number(body.textSize) : 12,
            createdBy: userId,
            updatedBy: userId,
        };

        const fileUrl = await generateAndUpload({ ensId, ...payload });
        const pdf = await EnsPdf.create({ ...payload, fileUrl });

        return { data: pdf };
    }

    static async update(id, ensId, body, userId) {
        const pdf = await EnsPdf.findOne({ where: { id, ensId } });
        if (!pdf) return { error: 'PDF not found', status: 404 };

        if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim())) {
            return { error: 'Title is required', status: 400 };
        }

        const fields = ['title', 'content', 'backgroundColor', 'textColor', 'textSize'];
        const updates = { updatedBy: userId };
        fields.forEach((f) => {
            if (body[f] !== undefined) {
                updates[f] = f === 'title' && typeof body[f] === 'string' ? body[f].trim() : body[f];
            }
        });
        if (updates.content !== undefined) updates.content = decodeContent(updates.content);

        const merged = {
            title: updates.title ?? pdf.title,
            content: updates.content ?? pdf.content,
            backgroundColor: updates.backgroundColor ?? pdf.backgroundColor,
            textColor: updates.textColor ?? pdf.textColor,
            textSize: updates.textSize ?? pdf.textSize,
        };

        updates.fileUrl = await generateAndUpload({ ensId, ...merged });

        await pdf.update(updates);
        return { data: pdf };
    }

    // ── Push (assign) multiple templates to ONE brand in one go ──────
    // body: { brandId, pdfTemplateIds: [1, 2, 3, ...] }
    // Har template ki EK INDEPENDENT COPY (content + style) us brand ke
    // liye ban jaati hai.
    // PRODUCTION LOGIC:
    // 1. If template already pushed to brand, no duplicate/overwrite
    // 2. If all templates already pushed, return 409 Conflict
    // 3. If mixed state, push only new templates and return already-pushed list
    static async pushTemplates(ensId, body, userId) {
        const { brandId } = body;

        if (!brandId || isNaN(Number(brandId))) {
            return { error: 'Valid brandId is required', status: 400 };
        }

        const brand = await User.findOne({ where: { id: Number(brandId) } });
        if (!brand) {
            return { error: 'Brand not found', status: 404 };
        }

        if (!Array.isArray(body.pdfTemplateIds) || body.pdfTemplateIds.length === 0) {
            return { error: 'pdfTemplateIds must be a non-empty array of template IDs', status: 400 };
        }

        const rawIds = body.pdfTemplateIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
        const pdfTemplateIds = [...new Set(rawIds)];

        if (pdfTemplateIds.length === 0) {
            return { error: 'pdfTemplateIds must contain valid positive integer IDs', status: 400 };
        }

        const templates = await EnsPdf.findAll({ where: { id: pdfTemplateIds, ensId } });
        if (templates.length === 0) {
            return { error: 'No matching PDF templates found for this ENS user', status: 404 };
        }

        const foundIds = templates.map((t) => t.id);
        const notFoundIds = pdfTemplateIds.filter((id) => !foundIds.includes(id));

        // Find already pushed templates for this brand
        const existingPushes = await EnsPdfBrandPush.findAll({
            where: {
                brandId: Number(brandId),
                ensPdfId: foundIds,
            },
        });
        const alreadyPushedIds = existingPushes.map((p) => p.ensPdfId);
        const alreadyPushedTemplates = templates.filter((t) => alreadyPushedIds.includes(t.id));
        const alreadyPushedDetails = alreadyPushedTemplates.map((t) => ({
            id: t.id,
            title: t.title || `Template #${t.id}`,
        }));
        const alreadyPushedTitles = alreadyPushedTemplates
            .map((t) => `'${t.title || `Template #${t.id}`}'`)
            .join(', ');

        // Filter templates that have not been pushed yet
        const templatesToPush = templates.filter((t) => !alreadyPushedIds.includes(t.id));

        // If all matching templates are already pushed
        if (templatesToPush.length === 0) {
            const errorMsg = alreadyPushedTemplates.length === 1
                ? `PDF template '${alreadyPushedTemplates[0].title || alreadyPushedTemplates[0].id}' is already pushed to this brand`
                : `PDF templates ${alreadyPushedTitles} are already pushed to this brand`;

            return {
                error: errorMsg,
                status: 409,
                data: {
                    alreadyPushed: alreadyPushedDetails,
                    alreadyPushedIds,
                    notFound: notFoundIds,
                },
            };
        }

        const pushedAt = new Date();
        const pushedRecords = [];

        for (const template of templatesToPush) {
            const push = await EnsPdfBrandPush.create({
                ensPdfId: template.id,
                brandId: Number(brandId),
                title: template.title,
                content: template.content,
                backgroundColor: template.backgroundColor,
                textColor: template.textColor,
                textSize: template.textSize,
                fileUrl: template.fileUrl,
                pushedAt,
                pushedBy: userId,
            });
            pushedRecords.push(push);
        }

        let message = 'PDF templates pushed successfully';
        if (alreadyPushedIds.length > 0) {
            message = `Pushed ${pushedRecords.length} PDF template(s). Template(s) ${alreadyPushedTitles} were already pushed to this brand.`;
        }

        return {
            message,
            data: {
                pushed: pushedRecords,
                alreadyPushed: alreadyPushedDetails,
                alreadyPushedIds,
                notFound: notFoundIds,
            },
        };
    }

    // ── Get all templates pushed to a given brand ─────────────────────
    static async getAllByBrand(ensId, brandId) {
        const rows = await EnsPdfBrandPush.findAll({
            where: { brandId },
            include: [{ model: EnsPdf, as: 'pdf', where: { ensId }, attributes: [] }],
            order: [['pushedAt', 'DESC']],
        });
        return { data: rows };
    }

    // ── Get a single pushed template — templateId can be either the ──
    // push record's own `id` (generated after push) or the original
    // `ensPdfId` — both work.
    static async getSingleByBrandAndTemplate(ensId, brandId, templateId) {
        const push = await EnsPdfBrandPush.findOne({
            where: {
                brandId,
                [Op.or]: [{ id: templateId }, { ensPdfId: templateId }],
            },
            include: [{ model: EnsPdf, as: 'pdf', where: { ensId }, attributes: [] }],
        });
        if (!push) return { error: 'Pushed PDF template not found for this brand', status: 404 };
        return { data: push };
    }

    // ── Update a single brand's copy independently ────────────────────
    // templateId same flexible lookup as above (push.id ya ensPdfId).
    static async updateSingleByBrandAndTemplate(ensId, brandId, templateId, body, userId) {
        const push = await EnsPdfBrandPush.findOne({
            where: {
                brandId,
                [Op.or]: [{ id: templateId }, { ensPdfId: templateId }],
            },
            include: [{ model: EnsPdf, as: 'pdf', where: { ensId }, attributes: [] }],
        });
        if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim())) {
            return { error: 'Title is required', status: 400 };
        }

        const fields = ['title', 'content', 'backgroundColor', 'textColor', 'textSize'];
        const updates = { pushedBy: userId };
        fields.forEach((f) => {
            if (body[f] !== undefined) {
                updates[f] = f === 'title' && typeof body[f] === 'string' ? body[f].trim() : body[f];
            }
        });
        if (updates.content !== undefined) updates.content = decodeContent(updates.content);

        const merged = {
            title: updates.title ?? push.title,
            content: updates.content ?? push.content,
            backgroundColor: updates.backgroundColor ?? push.backgroundColor,
            textColor: updates.textColor ?? push.textColor,
            textSize: updates.textSize ?? push.textSize,
        };

        updates.fileUrl = await generateAndUpload({ ensId: `${ensId}-brand-${brandId}`, ...merged });

        await push.update(updates);
        return { data: push };
    }

    // ── Unpush — remove one brand's copy of one template ──────────────
    static async unpushTemplate(ensId, brandId, templateId) {
        const push = await EnsPdfBrandPush.findOne({
            where: {
                brandId,
                [Op.or]: [{ id: templateId }, { ensPdfId: templateId }],
            },
            include: [{ model: EnsPdf, as: 'pdf', where: { ensId }, attributes: [] }],
        });
        if (!push) return { error: 'Pushed PDF template not found for this brand', status: 404 };

        await push.destroy();
        return { data: true };
    }

    // ── Delete a pdf entirely (and all its pushes) ───────────────────
    static async remove(id, ensId) {
        const pdf = await EnsPdf.findOne({ where: { id, ensId } });
        if (!pdf) return { error: 'PDF not found', status: 404 };

        await pdf.destroy(); // onDelete: CASCADE clears ens_pdf_brand_pushes
        return { data: true };
    }

    // ── Brand-side: list pdfs pushed to the logged-in brand ──────────
    static async getForBrand(brandId) {
        const rows = await EnsPdfBrandPush.findAll({
            where: { brandId },
            order: [['pushedAt', 'DESC']],
            include: [{ model: EnsPdf, as: 'pdf', attributes: ['id', 'backgroundColor', 'textColor', 'textSize', 'content'] }],
        });
        return { data: rows };
    }
}