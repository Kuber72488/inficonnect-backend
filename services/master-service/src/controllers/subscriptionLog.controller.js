import { SubscriptionLogService } from '../services/subscriptionLog.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const getSubscriptionLogs = async (req, res) => {
    try {
        const result = await SubscriptionLogService.getLogs(req.user, req.query);
        if (result.error) {
            return res.status(result.status || statusMaker.badRequest).json({
                statusCode: result.status || statusMaker.badRequest,
                message: result.error,
                success: false,
            });
        }
        return res.status(statusMaker.success).json({
            statusCode: statusMaker.success,
            message: 'Subscription logs fetched successfully',
            success: true,
            data: result.data,
        });
    } catch (err) {
        console.error('[SubscriptionLog] getSubscriptionLogs error:', err);
        return res.status(statusMaker.internalError).json({
            statusCode: statusMaker.internalError,
            message: apimessages.internalError || 'Internal server error',
            success: false,
        });
    }
};
