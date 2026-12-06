import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const CampaignCustomer = sequelize.define('CampaignCustomer', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  campaignId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  customerId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  storeId: {
    type: DataTypes.INTEGER,
    allowNull: true, // store-level scope (which store user added this customer)
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  addedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
}, {
  tableName: 'campaign_customers',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['campaignId', 'customerId'],
    },
    { fields: ['brandId'] },
    { fields: ['campaignId'] },
    { fields: ['customerId'] },
    { fields: ['storeId'] },
  ],
});

export default CampaignCustomer;
