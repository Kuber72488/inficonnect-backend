import { statusMaker } from '../helpers/statusMaker.js';
import { errorMessage } from '../helpers/response.js';

export const errorHandler = (err, req, res, _next) => {
  console.error('[Error]', err);

  // Sequelize validation error
  if (err.name === 'SequelizeValidationError') {
    return res
      .status(statusMaker.badRequest)
      .json(errorMessage(statusMaker.badRequest, {
        message: err.errors.map(e => e.message).join(', '),
      }));
  }

  // Sequelize unique constraint
  if (err.name === 'SequelizeUniqueConstraintError') {
    return res
      .status(statusMaker.conflict)
      .json(errorMessage(statusMaker.conflict, { message: 'Record already exists' }));
  }

  return res
    .status(statusMaker.internalError)
    .json(errorMessage(statusMaker.internalError, err));
};
