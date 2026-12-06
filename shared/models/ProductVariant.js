import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const ProductVariant = sequelize.define('ProductVariant', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  productId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  barcode: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  variant_id: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  title: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  size: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  sku: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  mrp: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  price: {
    type: DataTypes.STRING,
    allowNull: true, // only product based
  },
  image: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  images: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: [],
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  inventory_item_id: {
    type: DataTypes.STRING,
    allowNull: true,
  },

  inventory_quantity: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },

  inventory_policy: {
    type: DataTypes.STRING,
    allowNull: true,
  },

  inventory_management: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    allowNull: false,
  },
  deletedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
}, {
  tableName: 'product_variants',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['brandId', 'sku'],
    },
    {
      unique: true,
      fields: ['brandId', 'variant_id'],
    },
  ],
});

export default ProductVariant;
