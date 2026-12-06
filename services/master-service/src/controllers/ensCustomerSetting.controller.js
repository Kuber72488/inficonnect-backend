import { EnsCustomerSettingService } from '../services/ensCustomerSetting.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

// POST /api/master/customer-settings/upsert (Only ENS)
export const upsertCustomerSetting = async (req, res) => {
    try {
        const user = { userId: req.user?.userId, userType: req.user?.userType };
        const result = await EnsCustomerSettingService.upsertSetting(req.body, user);
        if (result.error) {
            return res.status(result.status || statusMaker.badRequest)
                .json(successMessage(result.status || statusMaker.badRequest, result.error));
        }

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Customer setting saved successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError)
            .json(errorMessage(statusMaker.internalError, e));
    }
};

// GET /api/master/customer-settings (Public — No Auth)
export const getCustomerSettings = async (req, res) => {
    try {
        const result = await EnsCustomerSettingService.getSettings(req.query);
        if (result.error) {
            return res.status(result.status || statusMaker.badRequest)
                .json(successMessage(result.status || statusMaker.badRequest, result.error));
        }

        return res.status(statusMaker.success)
            .json(successMessage(statusMaker.success, 'Customer settings fetched successfully', result.data));
    } catch (e) {
        return res.status(statusMaker.internalError)
            .json(errorMessage(statusMaker.internalError, e));
    }
};
