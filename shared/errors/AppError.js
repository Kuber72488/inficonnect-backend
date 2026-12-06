export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export const NotFoundError     = (msg = 'Resource not found') => new AppError(msg, 404, 'NOT_FOUND');
export const UnauthorizedError = (msg = 'Unauthorized')        => new AppError(msg, 401, 'UNAUTHORIZED');
export const ForbiddenError    = (msg = 'Forbidden')           => new AppError(msg, 403, 'FORBIDDEN');
export const BadRequestError   = (msg = 'Bad request')         => new AppError(msg, 400, 'BAD_REQUEST');
export const ConflictError     = (msg = 'Conflict')            => new AppError(msg, 409, 'CONFLICT');
