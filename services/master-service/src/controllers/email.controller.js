import { EmailService } from '../services/email.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

const handle = (fn) => async (req, res) => {
    try {
        const result = await fn(req, res);
        if (result?.error) {
            return res.status(result.status || statusMaker.badRequest)
                .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
        }
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result?.data ?? result));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

export const getAllTemplates = handle((req) => EmailService.getAllTemplates(req).then(data => ({ data })));
export const createTemplate = handle((req) => EmailService.createTemplate(req.body, req));
export const updateTemplate = handle((req) => EmailService.updateTemplate(req.body, req));
export const sendManual = handle((req) => EmailService.sendManual(req.body, req));
export const getTemplateById = handle((req) => EmailService.getTemplateById(req));