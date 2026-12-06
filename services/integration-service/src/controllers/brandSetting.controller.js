import { BrandSettingService } from '../services/brandSetting.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { uploadToCloudinary } from '../config/cloudinary.js';

// POST /api/integrations/brand-settings/upsert
export const upsertBrandSetting = async (req, res) => {
    try {
        if (req.user?.userType === 'super_admin' && req.user?.userType === 'ens') {
            return res.status(statusMaker.forbidden)
                .json(successMessage(statusMaker.forbidden, 'Only super_admin can manage brand settings'));
        }

        // ── File uploads (agar multer se files aayi hain) ──────────────
        // multer.fields([{ name: 'logo' }, { name: 'pdfFrontPage' }]) middleware route pe lagana hoga
        const files = req.files || {};

        if (files.logo?.[0]) {
            try {
                const logoResult = await uploadToCloudinary(
                    files.logo[0].buffer,
                    req.body.folder || 'brand-settings/logo'
                );
                req.body.siteLogoUrl = logoResult.secure_url || logoResult.url;
            } catch (err) {
                console.error('[Logo Upload Error]', err);
                return res.status(statusMaker.internalError)
                    .json(errorMessage(statusMaker.internalError, 'Logo upload failed'));
            }
        }

        if (files.pdfFrontPage?.[0]) {
            try {
                const pdfResult = await uploadToCloudinary(
                    files.pdfFrontPage[0].buffer,
                    req.body.folder || 'brand-settings/pdf-front-page'
                );
                req.body.pdfFrontPage = pdfResult.secure_url || pdfResult.url;
            } catch (err) {
                console.error('[PDF Front Page Upload Error]', err);
                return res.status(statusMaker.internalError)
                    .json(errorMessage(statusMaker.internalError, 'PDF front page upload failed'));
            }
        }
        // ────────────────────────────────────────────────────────────────

        const user = { userId: req.user?.userId };
        const result = await BrandSettingService.upsert(req.body, user);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.created)
            .json(successMessage(statusMaker.created, 'Brand settings saved successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// GET /api/integrations/brand-settings/:brandId
export const getBrandSetting = async (req, res) => {
    try {
        if (req.user?.userType !== 'super_admin' && req.user?.userType !== 'ens') {
            return res.status(statusMaker.forbidden)
                .json(successMessage(statusMaker.forbidden, 'Only super_admin can view brand settings'));
        }

        const { brandId } = req.params;
        const result = await BrandSettingService.getByBrandId(brandId);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Brand settings fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};

// DELETE /api/integrations/brand-settings/:brandId
export const deleteBrandSetting = async (req, res) => {
    try {
        if (req.user?.userType !== 'super_admin' && req.user?.userType !== 'ens') {
            return res.status(statusMaker.forbidden)
                .json(successMessage(statusMaker.forbidden, 'Only super_admin can delete brand settings'));
        }

        const { brandId } = req.params;
        const user = { userId: req.user?.userId };
        const result = await BrandSettingService.delete(brandId, user);
        if (result.error) return res.status(result.status).json(successMessage(result.status, result.error));

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Brand settings deleted successfully'));
    } catch (e) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, e));
    }
};