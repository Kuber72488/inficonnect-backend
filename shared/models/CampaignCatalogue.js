import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const CampaignCatalogue = sequelize.define('CampaignCatalogue', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  campaignId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  catalogueId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
}, {
  tableName: 'campaign_catalogues',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['campaignId', 'catalogueId'],
    },
    {
      fields: ['brandId'],
    },
    {
      fields: ['campaignId'],
    },
    {
      fields: ['catalogueId'],
    },
  ],
});

export default CampaignCatalogue;
