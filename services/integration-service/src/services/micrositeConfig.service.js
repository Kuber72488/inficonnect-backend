import { MicrositeConfig } from '../../../../shared/models/index.js';

export class MicrositeConfigService {
  static async getConfigByBrandId(brandId) {
    if (!brandId) {
      return { error: 'brandId is required', status: 400 };
    }

    let config = await MicrositeConfig.findOne({ where: { brandId } });
    if (!config) {
      config = await MicrositeConfig.create({ brandId });
    }

    return { data: config };
  }

  static async saveOrUpdateConfig(brandId, body) {
    if (!brandId) {
      return { error: 'brandId is required', status: 400 };
    }

    let config = await MicrositeConfig.findOne({ where: { brandId } });

    const allowedFields = [
      'microsite_base_url',
      'book_appointment_enabled',
      'full_payment_enabled',
      'partial_payment_enabled',
      'payment_gateway',
      'tax_enabled',
      'tax_type',
      'tax_percentage',
      'tax_inclusive',
      'shipping_enabled',
      'shipping_charge_type',
      'shipping_charge',
      'free_shipping_threshold',
      'handling_charge_enabled',
      'handling_charge_type',
      'handling_charge',
      'packaging_charge_enabled',
      'packaging_charge_type',
      'packaging_charge',
      'platform_fee_enabled',
      'platform_fee_type',
      'platform_fee',
      'convenience_fee_enabled',
      'convenience_fee_type',
      'convenience_fee',
      'cod_enabled',
      'cod_charge_type',
      'cod_charge',
      'partial_payment_type',
      'partial_payment_percentage',
      'partial_payment_fixed_amount',
    ];

    const updateData = {};
    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        updateData[field] = body[field];
      }
    }

    if (config) {
      await config.update(updateData);
    } else {
      config = await MicrositeConfig.create({
        brandId,
        ...updateData,
      });
    }

    return { data: config };
  }

  static async getPublicConfigByBrandId(brandId) {
    if (!brandId) {
      return { error: 'brandId parameter is required', status: 400 };
    }

    let config = await MicrositeConfig.findOne({ where: { brandId } });
    if (!config) {
      // Return standard default config structure for public consumption
      return {
        data: {
          brandId: Number(brandId),
          microsite_base_url: 'https://icmicrosite.fixlabs.ai/',
          book_appointment_enabled: true,
          full_payment_enabled: true,
          partial_payment_enabled: true,
          payment_gateway: 'razorpay',
          tax_enabled: true,
          tax_type: 'GST',
          tax_percentage: 18,
          tax_inclusive: true,
          shipping_enabled: true,
          shipping_charge_type: 'fixed',
          shipping_charge: 50,
          free_shipping_threshold: 999,
          handling_charge_enabled: false,
          handling_charge_type: 'fixed',
          handling_charge: 20,
          packaging_charge_enabled: false,
          packaging_charge_type: 'fixed',
          packaging_charge: 10,
          platform_fee_enabled: false,
          platform_fee_type: 'fixed',
          platform_fee: 10,
          convenience_fee_enabled: false,
          convenience_fee_type: 'fixed',
          convenience_fee: 10,
          cod_enabled: false,
          cod_charge_type: 'fixed',
          cod_charge: 30,
          partial_payment_type: 'percentage',
          partial_payment_percentage: 20,
          partial_payment_fixed_amount: 999,
        },
      };
    }

    return { data: config };
  }

  static async deleteConfig(brandId) {
    if (!brandId) {
      return { error: 'brandId is required', status: 400 };
    }

    const config = await MicrositeConfig.findOne({ where: { brandId } });
    if (!config) {
      return { error: 'Microsite configuration not found for this brand', status: 404 };
    }

    await config.destroy();
    return { data: { brandId, message: 'Microsite configuration deleted/reset successfully' } };
  }
}
