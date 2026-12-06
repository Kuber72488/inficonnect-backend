import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Order = sequelize.define('Order', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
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
  shopify_order_id: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  order_number: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  name: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  customerId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  shopify_customer_id: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  email: {
    type: DataTypes.STRING(150),
    allowNull: true,
  },
  phone: {
    type: DataTypes.STRING(30),
    allowNull: true,
  },
  currency: {
    type: DataTypes.STRING(10),
    allowNull: true,
  },
  total_price: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
  },
  subtotal_price: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
  },
  total_tax: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
  },
  total_discounts: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
  },
  financial_status: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  fulfillment_status: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  processed_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  billing_address: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  shipping_address: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  source_name: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
  note: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  tags: {
    type: DataTypes.JSONB,
    defaultValue: [],
  },
  cancel_reason: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  cancelled_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  raw_data: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  // 'cod' | 'prepaid' — Buy Now with COD flow me 'cod' set hota hai
  payment_method: {
    type: DataTypes.STRING(20),
    allowNull: true,
    defaultValue: 'prepaid',
  },
  // 'checkout' (cart se) | 'buy_now' (direct single-product order)
  order_type: {
    type: DataTypes.STRING(20),
    allowNull: true,
    defaultValue: 'checkout',
  },
  // Order kis store se fulfill hoga (store ka saaman customer tak jayega)
  storeId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  // Store ka staff jo is customer/catalogue se assign hai
  staffId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  // Shared-catalogue-link jisse ye order place hua (buyNow ise resolve karta
  // hai token se). Existing "financial_status"/"fulfillment_status" (Shopify
  // sync fields) se ALAG — ye order ka apna lifecycle status hai.
  catalogueId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'INITIATED', // INITIATED | CONFIRMED | SHIPPED | DELIVERED | CANCELLED
  },
  is_inventory_deducted: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    allowNull: false,
  },
}, {
  tableName: 'orders',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['brandId', 'shopify_order_id'],
    },
  ],
});

export default Order;