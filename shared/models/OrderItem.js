import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const OrderItem = sequelize.define('OrderItem', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  orderId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  platform: {
    type: DataTypes.STRING,
    defaultValue: 'shopify',
    allowNull: true,
  },
  shopify_line_item_id: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  productId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  product_id: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  variantId: {
    type: DataTypes.INTEGER,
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
  variant_title: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  sku: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  quantity: {
    type: DataTypes.INTEGER,
    defaultValue: 1,
  },
  price: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
  },
  total_discount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
  },
  weight: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true,
  },
  vendor: {
    type: DataTypes.STRING,
    allowNull: true,
  },
}, {
  tableName: 'order_items',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['orderId', 'shopify_line_item_id'],
    },
  ],
});

export default OrderItem;
