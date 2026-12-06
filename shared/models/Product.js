import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Product = sequelize.define('Product', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  product_id: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  title: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  body_html: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  vendorDetails: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  product_type: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  handle: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  status: {
    type: DataTypes.STRING,
    allowNull: true,
    defaultValue: 'active',
  },
  tags: {
    type: DataTypes.JSONB,
    defaultValue: [],
  },
  images: {
    type: DataTypes.JSONB,
    defaultValue: [],
  },
  image: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  platform: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'custom',
  },
  inventory_quantity: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },

  inventory_status: {
    type: DataTypes.STRING,
    defaultValue: 'out_of_stock',
  },
}, {
  tableName: 'products',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['brandId', 'product_id'],
    },
    {
      unique: true,
      fields: ['brandId', 'handle'],
    },
  ],
});

export default Product;
