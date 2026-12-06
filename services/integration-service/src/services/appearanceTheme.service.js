import { AppearanceTheme } from '../../../../shared/models/index.js';

const SECTION_FIELDS = ['identity', 'colors', 'typography', 'shape', 'copy', 'contact', 'features'];

// ── Features normalize: ensure showCart, showOrders, showAppointments; remove legacy showRatings, showStockBadge ──
function normalizeThemeFeatures(features) {
    if (!features || typeof features !== 'object') return features;
    const { showRatings, showStockBadge, ...rest } = features;
    
    const appointmentVal = rest.showAppointments !== undefined 
        ? rest.showAppointments 
        : (rest.showAppointment !== undefined ? rest.showAppointment : true);

    return {
        showWishlist: rest.showWishlist !== undefined ? rest.showWishlist : true,
        showCart: rest.showCart !== undefined ? rest.showCart : true,
        showOrders: rest.showOrders !== undefined ? rest.showOrders : true,
        showAppointments: appointmentVal,
        showShareButton: rest.showShareButton !== undefined ? rest.showShareButton : true,
        showLocationsButton: rest.showLocationsButton !== undefined ? rest.showLocationsButton : true,
        showBuyNow: rest.showBuyNow !== undefined ? rest.showBuyNow : true,
    };
}

function deepTrim(obj) {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj === 'string') return obj.trim();
    if (Array.isArray(obj)) return obj.map(deepTrim);
    if (typeof obj === 'object') {
        const trimmed = {};
        for (const [k, v] of Object.entries(obj)) {
            trimmed[k] = deepTrim(v);
        }
        return trimmed;
    }
    return obj;
}

// ── Payload normalize ────────────────────────────────────────────────────
function normalizeThemeBody(body) {
    if (!body || typeof body !== 'object') return body;
    let normalized = deepTrim(body);
    if (normalized && typeof normalized.theme === 'object' && normalized.theme !== null) {
        const { theme, ...rest } = normalized;
        normalized = { ...theme, ...rest };
    }
    if (normalized && normalized.features && typeof normalized.features === 'object') {
        normalized.features = normalizeThemeFeatures(normalized.features);
    }
    return normalized;
}

function formatThemeOutput(theme) {
    if (!theme) return theme;
    const json = typeof theme.toJSON === 'function' ? theme.toJSON() : { ...theme };
    if (json.features) {
        json.features = normalizeThemeFeatures(json.features);
    }
    return json;
}

// ── Validation for Identity, URLs, Domain, Colors, Typography, Shape, Copy, Contact ─────────────────────
function validateAppearanceThemePayload(body, isUpdate = false) {
    if (!body || typeof body !== 'object') return null;

    const htmlRegex = /<[^>]*>/;

    // 1. Identity validation (APP-N-001, APP-N-002, APP-N-003, APP-N-006, APP-N-007, APP-N-008, APP-N-026, APP-N-027, APP-N-051)
    if (body.identity !== undefined && body.identity !== null) {
        if (typeof body.identity !== 'object') {
            return { error: 'Identity must be a valid object', status: 400 };
        }

        const { brandName, tagline } = body.identity;

        // Brand Name (mandatory on creation, cannot be blank/spaces on update, max 100 chars, no XSS)
        if (!isUpdate) {
            if (!brandName || (typeof brandName === 'string' && !brandName.trim())) {
                return { error: 'Brand name is required in identity configuration', status: 400 };
            }
        } else if (brandName !== undefined) {
            if (typeof brandName !== 'string' || !brandName.trim()) {
                return { error: 'Brand name cannot be blank or only spaces', status: 400 };
            }
        }

        if (brandName && typeof brandName === 'string') {
            if (htmlRegex.test(brandName)) {
                return { error: 'HTML tags or script characters are not allowed in Brand name', status: 400 };
            }
            if (brandName.length > 100) {
                return { error: 'Brand name exceeds maximum allowed limit of 100 characters', status: 400 };
            }
        }

        // Tagline (cannot be only spaces, max 250 chars, no XSS)
        if (tagline !== undefined && tagline !== null) {
            if (typeof tagline === 'string' && tagline.length > 0 && !tagline.trim()) {
                return { error: 'Tagline cannot be only spaces', status: 400 };
            }
            if (typeof tagline === 'string') {
                if (htmlRegex.test(tagline)) {
                    return { error: 'HTML tags or script characters are not allowed in Tagline', status: 400 };
                }
                if (tagline.length > 250) {
                    return { error: 'Tagline exceeds maximum allowed limit of 250 characters', status: 400 };
                }
            }
        }

        // URL validations (logoUrl, logoUrlDark, faviconUrl)
        const urlConfigs = [
            { key: 'logoUrl', label: 'Logo URL' },
            { key: 'logoUrlDark', label: 'Dark Logo URL' },
            { key: 'faviconUrl', label: 'Favicon URL' },
        ];

        for (const { key, label } of urlConfigs) {
            const val = body.identity[key];
            if (val !== undefined && val !== null && typeof val === 'string' && val.trim() !== '') {
                const trimmed = val.trim();
                const lower = trimmed.toLowerCase();

                // Block unsupported / unsafe schemes
                if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('ftp:') || lower.startsWith('file:')) {
                    return { error: `Unsupported URL scheme for ${label}. Only http:// and https:// are allowed`, status: 400 };
                }

                // Check URL structure
                try {
                    const parsed = new URL(trimmed);
                    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                        return { error: `Invalid ${label}. Protocol must be http:// or https://`, status: 400 };
                    }
                } catch {
                    return { error: `Malformed or invalid URL for ${label}`, status: 400 };
                }
            }
        }
    }

    // 2. Microsite Domain validation — only spaces are rejected; any other value is accepted.
    if (body.micrositeDomain !== undefined && body.micrositeDomain !== null && typeof body.micrositeDomain === 'string' && body.micrositeDomain.trim() !== '') {
        const domain = body.micrositeDomain.trim();

        if (/\s/.test(domain)) {
            return { error: 'Microsite domain cannot contain spaces', status: 400 };
        }
    }

    // 3. Colors validation (APP-N-009, APP-N-010, APP-N-011)
    if (body.colors !== undefined && body.colors !== null && typeof body.colors === 'object') {
        const hexRegex = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/;
        for (const [key, val] of Object.entries(body.colors)) {
            if (val !== undefined && val !== null && typeof val === 'string' && val.trim() !== '') {
                const color = val.trim();
                if (!color.startsWith('#')) {
                    return { error: `Invalid color format for '${key}'. Hex colors must start with '#'`, status: 400 };
                }
                if (!hexRegex.test(color)) {
                    return { error: `Invalid hex color value or length for '${key}'. Expected valid hex code (e.g. #FFF or #FFFFFF)`, status: 400 };
                }
            }
        }
    }

    // 4. Typography validation (APP-N-012, APP-N-013)
    if (body.typography !== undefined && body.typography !== null && typeof body.typography === 'object') {
        const { headingFont, bodyFont, headingFontUrl, bodyFontUrl } = body.typography;

        for (const [fontKey, fontVal] of Object.entries({ headingFont, bodyFont })) {
            if (fontVal !== undefined && fontVal !== null && typeof fontVal === 'string' && fontVal.trim()) {
                if (htmlRegex.test(fontVal) || fontVal.length > 80) {
                    return { error: `Invalid font family for '${fontKey}'`, status: 400 };
                }
            }
        }

        for (const [urlKey, urlVal] of Object.entries({ headingFontUrl, bodyFontUrl })) {
            if (urlVal !== undefined && urlVal !== null && typeof urlVal === 'string' && urlVal.trim()) {
                const trimmed = urlVal.trim();
                try {
                    const parsed = new URL(trimmed);
                    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                        return { error: `Invalid URL protocol for '${urlKey}'. Must be http:// or https://`, status: 400 };
                    }
                    if (!parsed.hostname.includes('fonts.googleapis.com') && !parsed.hostname.includes('fonts.gstatic.com')) {
                        return { error: `Invalid Google Font URL for '${urlKey}'. Expected Google Fonts URL`, status: 400 };
                    }
                } catch {
                    return { error: `Malformed or invalid URL for '${urlKey}'`, status: 400 };
                }
            }
        }
    }

    // 5. Shape / Radius validation (APP-N-014, APP-N-015, APP-N-016)
    if (body.shape !== undefined && body.shape !== null && typeof body.shape === 'object') {
        const radiusFields = ['radiusSm', 'radiusMd', 'radiusLg', 'radiusFull'];
        for (const rKey of radiusFields) {
            const rVal = body.shape[rKey];
            if (rVal !== undefined && rVal !== null && rVal !== '') {
                // radiusFull can be boolean (true/false) or string "full" or numeric with units
                if (rKey === 'radiusFull' && typeof rVal === 'boolean') {
                    continue;  // Boolean values allowed for radiusFull
                }
                if (rKey === 'radiusFull' && typeof rVal === 'string' && rVal.toLowerCase() === 'full') {
                    continue;  // String "full" allowed for radiusFull
                }
                const str = String(rVal).trim();
                const match = str.match(/^(-?\d+(\.\d+)?)(px|rem|em|%)?$/i);
                if (!match) {
                    return { error: `Invalid non-numeric value for radius field '${rKey}'`, status: 400 };
                }
                const num = parseFloat(match[1]);
                if (num < 0) {
                    return { error: `Radius field '${rKey}' cannot be negative`, status: 400 };
                }
                const maxAllowed = rKey === 'radiusFull' ? 9999 : 100;
                if (num > maxAllowed) {
                    return { error: `Radius field '${rKey}' exceeds maximum allowed value (${maxAllowed}px)`, status: 400 };
                }
            }
        }
    }

    // 6. Copy validation (APP-N-017, APP-N-018, APP-N-019)
    if (body.copy !== undefined && body.copy !== null && typeof body.copy === 'object') {
        const { currencyLocale, currencySymbol, ...otherCopy } = body.copy;

        if (currencyLocale !== undefined && currencyLocale !== null && typeof currencyLocale === 'string' && currencyLocale.trim()) {
            const loc = currencyLocale.trim();
            const localeRegex = /^[a-zA-Z]{2,3}([-_][a-zA-Z0-9]{2,4})?$/;
            if (!localeRegex.test(loc) || loc.length > 10) {
                return { error: 'Invalid currency locale format (e.g. en-IN, en-US)', status: 400 };
            }
        }

        if (currencySymbol !== undefined && currencySymbol !== null && typeof currencySymbol === 'string' && currencySymbol.trim()) {
            const sym = currencySymbol.trim();
            if (htmlRegex.test(sym) || sym.length > 6) {
                return { error: 'Invalid currency symbol (maximum 6 characters allowed, e.g. ₹, $, €)', status: 400 };
            }
        }

        for (const [copyKey, copyVal] of Object.entries(otherCopy)) {
            if (copyVal !== undefined && copyVal !== null && typeof copyVal === 'string') {
                if (htmlRegex.test(copyVal)) {
                    return { error: `HTML/Script characters are not allowed in '${copyKey}'`, status: 400 };
                }
                if (copyVal.length > 100) {
                    return { error: `Text for '${copyKey}' exceeds maximum allowed limit of 100 characters`, status: 400 };
                }
            }
        }
    }

    // 7. Contact validation (APP-N-020, APP-N-021, APP-N-022, APP-N-023, APP-N-024, APP-N-025, APP-N-028)
    if (body.contact !== undefined && body.contact !== null && typeof body.contact === 'object') {
        const { whatsappNumber, supportPhone, instagramUrl, websiteUrl } = body.contact;

        const phonePattern = /^\+?[0-9\s\-()]{10,20}$/;
        for (const [phoneKey, phoneVal] of Object.entries({ whatsappNumber, supportPhone })) {
            if (phoneVal !== undefined && phoneVal !== null && typeof phoneVal === 'string' && phoneVal.trim() !== '') {
                const trimmedPhone = phoneVal.trim();
                const digitsOnly = trimmedPhone.replace(/\D/g, '');
                if (!phonePattern.test(trimmedPhone) || digitsOnly.length < 10 || digitsOnly.length > 15) {
                    return { error: `Invalid ${phoneKey === 'whatsappNumber' ? 'WhatsApp number' : 'Support phone'}. Must be a valid 10-15 digit phone number`, status: 400 };
                }
            }
        }

        for (const [urlKey, urlVal] of Object.entries({ instagramUrl, websiteUrl })) {
            if (urlVal !== undefined && urlVal !== null && typeof urlVal === 'string' && urlVal.trim() !== '') {
                const trimmed = urlVal.trim();
                const lower = trimmed.toLowerCase();

                if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('ftp:') || lower.startsWith('file:')) {
                    return { error: `Unsupported or unsafe URL scheme for ${urlKey}. Only http:// and https:// are allowed`, status: 400 };
                }

                try {
                    const parsed = new URL(trimmed);
                    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                        return { error: `Invalid URL protocol for ${urlKey}. Must be http:// or https://`, status: 400 };
                    }
                    if (urlKey === 'instagramUrl' && !parsed.hostname.includes('instagram.com')) {
                        return { error: 'Please provide a valid Instagram URL (e.g. https://instagram.com/yourprofile)', status: 400 };
                    }
                } catch {
                    return { error: `Malformed or invalid URL for ${urlKey}`, status: 400 };
                }
            }
        }
    }

    return null;
}

export class AppearanceThemeService {

    // CREATE — naya theme record banayega ek brand ke liye
    // Body: { themeId, brandId, parentId, identity, colors, typography, shape, copy, contact, features }
    static async create(body, user) {
        body = normalizeThemeBody(body);
        const { themeId, brandId } = body;

        if (!themeId) return { error: 'Theme ID is required', status: 400 };
        if (!brandId) return { error: 'Brand ID is required', status: 400 };

        const valError = validateAppearanceThemePayload(body, false);
        if (valError) return valError;

        const existing = await AppearanceTheme.findOne({ where: { brandId } });
        if (existing) return { error: 'A theme already exists for this brand. Please use upsert or update.', status: 409 };

        const createData = {
            themeId,
            brandId,
            parentId: body.parentId ?? null,
            micrositeDomain: body.micrositeDomain ? body.micrositeDomain.trim() : null,
            createdBy: user?.userId,
        };
        for (const f of SECTION_FIELDS) {
            if (body[f] !== undefined) createData[f] = body[f];
        }

        const theme = await AppearanceTheme.create(createData);
        return { data: formatThemeOutput(theme) };
    }

    // UPSERT — agar brand ka theme exist karta hai to update, nahi to create
    static async upsert(body, user) {
        body = normalizeThemeBody(body);
        const { brandId } = body;
        if (!brandId) return { error: 'Brand ID is required', status: 400 };

        const existing = await AppearanceTheme.findOne({ where: { brandId } });

        const valError = validateAppearanceThemePayload(body, !!existing);
        if (valError) return valError;

        const updateData = { updatedBy: user?.userId };
        if (body.themeId !== undefined) updateData.themeId = body.themeId;
        if (body.parentId !== undefined) updateData.parentId = body.parentId;
        if (body.micrositeDomain !== undefined) updateData.micrositeDomain = body.micrositeDomain ? body.micrositeDomain.trim() : null;
        for (const f of SECTION_FIELDS) {
            if (body[f] !== undefined) updateData[f] = body[f];
        }

        if (existing) {
            await existing.update(updateData);
            return { data: formatThemeOutput(existing) };
        }

        if (!body.themeId) return { error: 'Theme ID is required', status: 400 };

        updateData.brandId = brandId;
        updateData.createdBy = user?.userId;
        const theme = await AppearanceTheme.create(updateData);
        return { data: formatThemeOutput(theme) };
    }

    // GET ALL — optional filters: brandId, parentId
    static async getAll(query) {
        const where = {};
        if (query.brandId) where.brandId = query.brandId;
        if (query.parentId) where.parentId = query.parentId;

        const themes = await AppearanceTheme.findAll({ where, order: [['createdAt', 'DESC']] });
        return { data: themes.map(formatThemeOutput) };
    }

    // GET BY ID (primary key)
    static async getById(id) {
        const theme = await AppearanceTheme.findByPk(id);
        if (!theme) return { error: 'Theme not found', status: 404 };
        return { data: formatThemeOutput(theme) };
    }

    // GET BY BRAND ID — storefront/public isi se theme fetch karega
    static async getByBrandId(brandId) {
        if (!brandId?.toString().trim()) return { error: 'Brand ID is required', status: 400 };

        const theme = await AppearanceTheme.findOne({ where: { brandId } });
        if (!theme) return { error: 'No theme found for this brand', status: 404 };

        return { data: formatThemeOutput(theme) };
    }

    // UPDATE (by id) — partial update, sirf bheje gaye fields update honge, JSON sections merge hoti hain
    static async update(id, body, user) {
        body = normalizeThemeBody(body);
        const theme = await AppearanceTheme.findByPk(id);
        if (!theme) return { error: 'Theme not found', status: 404 };

        const valError = validateAppearanceThemePayload(body, true);
        if (valError) return valError;

        const updateData = { updatedBy: user?.userId };
        if (body.themeId !== undefined) updateData.themeId = body.themeId;
        if (body.parentId !== undefined) updateData.parentId = body.parentId;
        if (body.micrositeDomain !== undefined) updateData.micrositeDomain = body.micrositeDomain ? body.micrositeDomain.trim() : null;
        if (body.isActive !== undefined) updateData.isActive = body.isActive;

        for (const f of SECTION_FIELDS) {
            if (body[f] !== undefined) {
                // Agar caller ne null bheja hai to clear kar do, warna merge karo
                if (body[f] === null) {
                    updateData[f] = null;
                } else {
                    updateData[f] = { ...(theme[f] || {}), ...body[f] };
                }
            }
        }

        await theme.update(updateData);
        return { data: formatThemeOutput(theme) };
    }

    // DELETE (by id)
    static async delete(id) {
        const theme = await AppearanceTheme.findByPk(id);
        if (!theme) return { error: 'Theme not found', status: 404 };

        await theme.destroy();
        return { success: true };
    }
}