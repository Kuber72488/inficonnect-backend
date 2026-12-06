import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const CatalogueStore = sequelize.define('CatalogueStore', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  catalogueId: {
    type: DataTypes.INTEGER,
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
  createdBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  updatedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
}, {
  tableName: 'catalogue_stores',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['catalogueId', 'storeId'],
    },
    {
      fields: ['brandId'],
    },
  ],
});

export default CatalogueStore;
