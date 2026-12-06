import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const StoreProduct = sequelize.define('StoreProduct', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  storeId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  storeCode: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  productId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  variantId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  status: {
    type: DataTypes.STRING,
    allowNull: true,
    defaultValue: 'active',
  },
  assignedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  }
}, {
  tableName: 'store_products',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['storeId', 'productId', 'variantId'],
    }
  ]
});

export default StoreProduct;
