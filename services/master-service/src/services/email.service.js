import { EmailTemplate } from '../../../../shared/models/index.js';
import { sendBrandEmail, renderTemplate,sendPlatformEmail } from '../../../../shared/utils/mailer.js';
import brandWelcomeTemplate from '../email/templates/brandWelcome.template.js';
import loginTemplate from '../email/templates/login.template.js';

// Brand-scoped (like attribute system) — each brand can only view/edit/send their own templates

// By default, each brand sees two templates (onboarding and login), regardless of custom templates created
// These are "virtual" rows — not stored in DB, only injected in list response until brand creates their own for that type
// (then their custom one is shown instead, overriding default). Fixed variables are always sent from backend
// — frontend submission is ignored and replaced with these values
const FIXED_VARIABLES = {
    platformName: 'InfiConnect',
    dashboardUrl: 'https://icconsole.fixlabs.ai/login',
    // Platform logo for the email header. Always filled by the server, so the
    // user never has to enter it. Override with PLATFORM_LOGO_URL in .env.
    logoUrl: process.env.PLATFORM_LOGO_URL || 'https://icadmindev.fixlabs.ai/inficonnect.png',
};

const DEFAULT_TEMPLATES = [
    {
        name: 'Brand Onboarding Email',
        type: 'onboarding',
        subject: 'Welcome to {{platformName}}, {{brandName}}!',
        html: brandWelcomeTemplate({}),
    },
    {
        name: 'Login Details Email',
        type: 'login',
        subject: 'Your {{platformName}} Login Details',
        html: loginTemplate({}),
    },
];

export class EmailService {

    // ═══════════════════════════════════════════════════════════════════
    // GET /api/master/email-templates/get
    // ═══════════════════════════════════════════════════════════════════
    static async getAllTemplates(req) {
        // const { brandId } = req.user;
        const { brandId,type, status } = req.query;

        const where = { brandId };
        if (type) where.type = type;
        if (status) where.status = status;

        const templates = await EmailTemplate.findAll({ where, order: [['createdAt', 'DESC']] });
        // Real, brand-customized templates — explicitly flagged isDefault:false
        // so the frontend can check `isDefault` on every row without relying
        // on it being merely absent/undefined for the non-default ones.
        const realTemplates = templates.map((t) => ({ ...t.toJSON(), isDefault: false }));

        const existingTypes = new Set(templates.map((t) => t.type));
        const defaults = DEFAULT_TEMPLATES
            .filter((d) => !existingTypes.has(d.type))
            .filter((d) => !type || d.type === type)
            .filter((d) => !status || status === 'active')
            .map((d) => ({
                id: null,
                brandId: brandId ? Number(brandId) : null,
                name: d.name,
                subject: d.subject,
                html: d.html,
                type: d.type,
                status: 'active',
                isDefault: true,
                createdAt: null,
                updatedAt: null,
            }));

        return [...realTemplates, ...defaults];
    }
    static async getTemplateById(req) {
        const { id } = req.query;
        if (!id) return { error: 'id query param is required', status: 400 };
        const template = await EmailTemplate.findByPk(id);
        if (!template) return { error: 'Template not found', status: 404 };
        return { data: template };
    }
    // ═══════════════════════════════════════════════════════════════════
    // POST /api/master/email-templates/create
    // ═══════════════════════════════════════════════════════════════════
    static async createTemplate(body, req) {
        const { brandId } = req.query;
        const { name, subject, html, type } = body;
        const userRole = req.user?.userId;

        if (!name?.trim() || !subject?.trim() || !html?.trim()) {
            return { error: 'name, subject and html are required', status: 400 };
        }

        const existing = await EmailTemplate.findOne({ where: { brandId, name: name.trim() } });
        if (existing) return { error: 'A template with this name already exists', status: 409 };

        const template = await EmailTemplate.create({
            brandId,
            name: name.trim(),
            subject: subject.trim(),
            html,
            type: type?.trim() || 'general',
            createdBy: userRole,
        });
        return { data: template };
    }

    // ═══════════════════════════════════════════════════════════════════
    // PUT /api/master/email-templates/update/:id
    // ═══════════════════════════════════════════════════════════════════
    static async updateTemplate(body, req) {
        const { id } = req.query;
        const { name, subject, html, type, status } = body;
        const userRole = req.user?.userId;

        if (!id) return { error: 'id query param is required', status: 400 };

        const template = await EmailTemplate.findOne({ where: { id } });
        if (!template) return { error: 'Template not found', status: 404 };

        await template.update({
            ...(name !== undefined && { name: name.trim() }),
            ...(subject !== undefined && { subject: subject.trim() }),
            ...(html !== undefined && { html }),
            ...(type !== undefined && { type }),
            ...(status !== undefined && { status }),
            updatedBy: userRole,
        });
        return { data: template };
    }

    // ═══════════════════════════════════════════════════════════════════
    // POST /api/master/email/send-manual
    // ═══════════════════════════════════════════════════════════════════
    static async sendManual(body, req) {
        const { brandId } = req.query;
        const { to, templateName, variables = {} } = body;

        if (!brandId) return { error: 'brandId query param is required', status: 400 };
        if (!to?.trim()) return { error: 'to (recipient email) is required', status: 400 };
        if (!templateName?.trim()) return { error: 'templateName is required', status: 400 };

        // Pehle brand ka apna (custom) template dhoondo. Na mile to DEFAULT_TEMPLATES
        // Fall back to virtual rows from getAllTemplates (marked isDefault:true),
        // otherwise sending a default template from list would cause 404
        const wanted = templateName.trim();
        const template =
            (await EmailTemplate.findOne({ where: { brandId, name: wanted, status: 'active' } })) ||
            DEFAULT_TEMPLATES.find((d) => d.name === wanted || d.type === wanted);
        if (!template) return { error: `No active template found with name "${templateName}" for this brand`, status: 404 };

        const allVariables = { ...variables, ...FIXED_VARIABLES };
        const subject = renderTemplate(template.subject, allVariables);
        const html = renderTemplate(template.html, allVariables);

        // ENS is always the sender — brand never sends directly
        // No need to look up brand's SMTP; email always uses platform's .env SMTP account
        try {
            await sendPlatformEmail({ to: to.trim(), subject, html });
        } catch (err) {
            return { error: err.message, status: 400 };
        }

        return { data: { to: to.trim(), subject, templateName: template.name, brandId } };
    }

}