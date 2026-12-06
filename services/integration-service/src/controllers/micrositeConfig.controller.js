import { MicrositeConfigService } from '../services/micrositeConfig.service.js';

export const getMicrositeConfig = async (req, res) => {
  try {
    const brandId = req.user?.brandId;
    const result = await MicrositeConfigService.getConfigByBrandId(brandId);

    if (result.error) {
      const status = result.status || 400;
      return res.status(status).json({
        statusCode: status,
        message: result.error,
        success: false,
      });
    }

    return res.status(200).json({
      statusCode: 200,
      message: 'Microsite configuration fetched successfully',
      success: true,
      data: result.data,
    });
  } catch (error) {
    return res.status(500).json({
      statusCode: 500,
      message: error?.message || 'Internal server error',
      success: false,
    });
  }
};

export const saveOrUpdateMicrositeConfig = async (req, res) => {
  try {
    const brandId = req.user?.brandId;
    const result = await MicrositeConfigService.saveOrUpdateConfig(brandId, req.body);

    if (result.error) {
      const status = result.status || 400;
      return res.status(status).json({
        statusCode: status,
        message: result.error,
        success: false,
      });
    }

    return res.status(200).json({
      statusCode: 200,
      message: 'Microsite configuration saved successfully',
      success: true,
      data: result.data,
    });
  } catch (error) {
    return res.status(500).json({
      statusCode: 500,
      message: error?.message || 'Internal server error',
      success: false,
    });
  }
};

export const getPublicMicrositeConfig = async (req, res) => {
  try {
    const { brandId } = req.params;
    const result = await MicrositeConfigService.getPublicConfigByBrandId(brandId);

    if (result.error) {
      const status = result.status || 400;
      return res.status(status).json({
        statusCode: status,
        message: result.error,
        success: false,
      });
    }

    return res.status(200).json({
      statusCode: 200,
      message: 'Public microsite configuration fetched successfully',
      success: true,
      data: result.data,
    });
  } catch (error) {
    return res.status(500).json({
      statusCode: 500,
      message: error?.message || 'Internal server error',
      success: false,
    });
  }
};

export const deleteMicrositeConfig = async (req, res) => {
  try {
    const brandId = req.user?.brandId;
    const result = await MicrositeConfigService.deleteConfig(brandId);

    if (result.error) {
      const status = result.status || 400;
      return res.status(status).json({
        statusCode: status,
        message: result.error,
        success: false,
      });
    }

    return res.status(200).json({
      statusCode: 200,
      message: 'Microsite configuration reset/deleted successfully',
      success: true,
      data: result.data,
    });
  } catch (error) {
    return res.status(500).json({
      statusCode: 500,
      message: error?.message || 'Internal server error',
      success: false,
    });
  }
};
