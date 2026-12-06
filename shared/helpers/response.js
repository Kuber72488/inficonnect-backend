export const successMessage = (statusCode, message, data = null) => {
  const response = { statusCode, message, success: true };
  if (data !== null) response.data = data;
  return response;
};

export const errorMessage = (statusCode, error) => ({
  statusCode,
  message: error?.errors?.[0]?.message || error?.message || 'Something went wrong', // 👈 fix: Sequelize ka asli reason dikhao
  success: false,
  ...(process.env.NODE_ENV === 'development' && { stack: error?.stack }),
});