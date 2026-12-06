import { CartQuoteService } from '../services/cartQuote.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';

export const calculateCartQuote = async (req, res) => {
  try {
    const result = await CartQuoteService.calculateCartQuote(req);
    if (result.error) {
      return res
        .status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
    }
    return res
      .status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Cart quote calculated successfully', result.data));
  } catch (error) {
    return res
      .status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

export const getQuoteById = async (req, res) => {
  try {
    const { quoteId } = req.params;
    const result = await CartQuoteService.getQuoteById(quoteId);
    if (result.error) {
      return res
        .status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, new Error(result.error)));
    }
    return res
      .status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Cart quote retrieved successfully', result.data));
  } catch (error) {
    return res
      .status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};
