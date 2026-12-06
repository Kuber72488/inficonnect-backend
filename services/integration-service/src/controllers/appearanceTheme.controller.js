import { AppearanceThemeService } from '../services/appearanceTheme.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

// POST /api/integrations/appearance
export const createTheme = async (req, res) => {
    try {
        const user = { userId: req.user?.userId };
        const result = await AppearanceThemeService.create(req.body, user);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created)
            .json(successMessage(statusMaker.created, 'Theme created successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// POST /api/integrations/appearance/upsert
export const upsertTheme = async (req, res) => {
    try {
        const user = { userId: req.user?.userId };
        const result = await AppearanceThemeService.upsert(req.body, user);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Theme saved successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// GET /api/integrations/appearance?brandId=&parentId=
export const getAllThemes = async (req, res) => {
    try {
        const result = await AppearanceThemeService.getAll(req.query);
        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Themes fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// GET /api/integrations/appearance/:id
export const getThemeById = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await AppearanceThemeService.getById(id);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Record fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// GET /api/integrations/appearance/public?customerUrl=https://tanishq.co.in
// Public — NO auth/token chahiye. Brand customerUrl (domain) se verify hoti hai.
export const getThemeByCustomerUrl = async (req, res) => {
    try {
        const customerUrl = req.query.brandId || req.query.customerUrl || req.headers.origin || req.headers.referer;
        if (!customerUrl) {
            return res.status(statusMaker.badRequest)
                .json(successMessage(statusMaker.badRequest, 'customerUrl (query param) ya Origin/Referer header required hai'));
        }

        const result = await AppearanceThemeService.getByBrandId(req.query.brandId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Record fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// GET /api/integrations/appearance/brand/:brandId
export const getThemeByBrandId = async (req, res) => {
    try {
        const { brandId } = req.params;
        const result = await AppearanceThemeService.getByBrandId(brandId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Record fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// PUT /api/integrations/appearance/:id
export const updateTheme = async (req, res) => {
    try {
        const { id } = req.params;
        const user = { userId: req.user?.userId };
        const result = await AppearanceThemeService.update(id, req.body, user);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Theme updated successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// DELETE /api/integrations/appearance/:id
export const deleteTheme = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await AppearanceThemeService.delete(id);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Theme deleted successfully'));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};