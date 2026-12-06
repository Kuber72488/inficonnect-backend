import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const MicrositeConfig = sequelize.define('MicrositeConfig', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    unique: true,
  },
  microsite_base_url: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'https://icmicrosite.fixlabs.ai/',
  },
  book_appointment_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  full_payment_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  partial_payment_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  payment_gateway: {
    type: DataTypes.STRING,
    defaultValue: 'razorpay',
  },

  // Tax
  tax_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  tax_type: {
    type: DataTypes.STRING,
    defaultValue: 'GST',
  },
  tax_percentage: {
    type: DataTypes.FLOAT,
    defaultValue: 18,
  },
  tax_inclusive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },

  // Shipping
  shipping_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  shipping_charge_type: {
    type: DataTypes.STRING,
    defaultValue: 'fixed', // fixed | percentage
  },
  shipping_charge: {
    type: DataTypes.FLOAT,
    defaultValue: 50,
  },
  free_shipping_threshold: {
    type: DataTypes.FLOAT,
    defaultValue: 999,
  },

  // Handling
  handling_charge_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  handling_charge_type: {
    type: DataTypes.STRING,
    defaultValue: 'fixed', // fixed | percentage
  },
  handling_charge: {
    type: DataTypes.FLOAT,
    defaultValue: 20,
  },

  // Packaging
  packaging_charge_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  packaging_charge_type: {
    type: DataTypes.STRING,
    defaultValue: 'fixed', // fixed | percentage
  },
  packaging_charge: {
    type: DataTypes.FLOAT,
    defaultValue: 10,
  },

  // Platform
  platform_fee_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  platform_fee_type: {
    type: DataTypes.STRING,
    defaultValue: 'fixed', // fixed | percentage
  },
  platform_fee: {
    type: DataTypes.FLOAT,
    defaultValue: 10,
  },

  // Convenience
  convenience_fee_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  convenience_fee_type: {
    type: DataTypes.STRING,
    defaultValue: 'fixed', // fixed | percentage
  },
  convenience_fee: {
    type: DataTypes.FLOAT,
    defaultValue: 10,
  },

  // COD
  cod_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  cod_charge_type: {
    type: DataTypes.STRING,
    defaultValue: 'fixed',
  },
  cod_charge: {
    type: DataTypes.FLOAT,
    defaultValue: 30,
  },

  // Partial Payment
  partial_payment_type: {
    type: DataTypes.STRING,
    defaultValue: 'percentage', // percentage | fixed
  },
  partial_payment_percentage: {
    type: DataTypes.FLOAT,
    defaultValue: 20,
  },
  partial_payment_fixed_amount: {
    type: DataTypes.FLOAT,
    defaultValue: 999,
  },
}, {
  tableName: 'microsite_configs',
  timestamps: true,
});

export default MicrositeConfig;
