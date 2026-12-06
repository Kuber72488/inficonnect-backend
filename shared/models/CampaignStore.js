import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const CampaignStore = sequelize.define('CampaignStore', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  campaignId: {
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
  assignedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
}, {
  tableName: 'campaign_stores',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['campaignId', 'storeId'],
    },
    { fields: ['brandId'] },
    { fields: ['campaignId'] },
    { fields: ['storeId'] },
  ],
});

export default CampaignStore;
