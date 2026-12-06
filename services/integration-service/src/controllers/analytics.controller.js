import { AnalyticsService } from '../services/analytics.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

export const getDashboardAnalytics = async (req, res) => {
    try {
        const userObj = {
            id: req.user?.id || req.user?.userId,
            userId: req.user?.userId || req.user?.id,
            brandId: req.user?.brandId,
            userType: req.user?.userType,
            roles: req.user?.roles,
            storeId: req.user?.storeId,
            parentId: req.user?.parentId,
        };

        const dateQuery = {
            range: req.query?.range,
            from: req.query?.from,
            to: req.query?.to,
        };

        const result = await AnalyticsService.getDashboardKpis(userObj, dateQuery);
        if (result.error) {
            return res.status(result.status || statusMaker.badRequest)
                .json(successMessage(result.status || statusMaker.badRequest, result.error));
        }

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Dashboard analytics fetched successfully', result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const getModuleAnalytics = async (req, res) => {
    try {
        const { moduleName } = req.params;
        const userObj = {
            id: req.user?.id || req.user?.userId,
            userId: req.user?.userId || req.user?.id,
            brandId: req.user?.brandId,
            userType: req.user?.userType,
            roles: req.user?.roles,
            storeId: req.user?.storeId,
            parentId: req.user?.parentId,
        };

        const dateQuery = {
            range: req.query?.range,
            from: req.query?.from,
            to: req.query?.to,
        };

        const result = await AnalyticsService.getModuleKpis(moduleName, userObj, dateQuery);
        if (result.error) {
            return res.status(result.status || statusMaker.badRequest)
                .json(successMessage(result.status || statusMaker.badRequest, result.error));
        }

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, `${moduleName} analytics fetched successfully`, result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const getCatalogueTrendAnalytics = async (req, res) => {
    try {
        const userObj = {
            id: req.user?.id || req.user?.userId,
            userId: req.user?.userId || req.user?.id,
            brandId: req.user?.brandId,
            userType: req.user?.userType,
            roles: req.user?.roles,
            storeId: req.user?.storeId,
            parentId: req.user?.parentId,
        };

        const result = await AnalyticsService.getCatalogueTrends(userObj, {
            months: req.query?.months,
            from: req.query?.from,
            to: req.query?.to,
        });
        if (result.error) {
            return res.status(result.status || statusMaker.badRequest)
                .json(successMessage(result.status || statusMaker.badRequest, result.error));
        }

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Catalogue share trend fetched successfully', result.data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const getStoreAnalytics = async (req, res) => {
    try {
        const storeId = req.query?.storeId;
        if (!storeId) {
            return res.status(400).json(successMessage(400, 'Store ID is required. Pass ?storeId=<id>'));
        }

        const userObj = {
            id: req.user?.id || req.user?.userId,
            userId: req.user?.userId || req.user?.id,
            brandId: req.user?.brandId,
            userType: req.user?.userType,
            roles: req.user?.roles,
            storeId: parseInt(storeId, 10),  // Frontend se ALWAYS aaye
            parentId: req.user?.parentId,
        };

        const range = req.query?.range || 'all';

        const result = await AnalyticsService.getStoreAnalytics(userObj, { range });

        if (result.error) {
            return res.status(result.status || statusMaker.badRequest)
                .json(successMessage(result.status || statusMaker.badRequest, result.error));
        }

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Store analytics fetched successfully', result.data));
    } catch (error) {
        console.error('[Controller] Exception caught:', error);
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};