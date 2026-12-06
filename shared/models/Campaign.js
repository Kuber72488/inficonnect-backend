import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Campaign = sequelize.define('Campaign', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  campaignName: {
    type: DataTypes.STRING(150),
    allowNull: false,
  },
  catalogueId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  // sendType is set by Store User during configure
  sendType: {
    type: DataTypes.ENUM('immediate', 'scheduled'),
    allowNull: true,
    defaultValue: null,
  },
  sendAfterValue: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  sendAfterUnit: {
    type: DataTypes.ENUM('minutes', 'hours', 'days', 'weeks'),
    allowNull: true,
  },
  // startDate/endDate only required for scheduled; null for immediate or unconfigured
  startDate: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  endDate: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  status: {
    type: DataTypes.ENUM('draft', 'scheduled', 'live', 'ended'),
    allowNull: false,
    defaultValue: 'draft',
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  createdBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  updatedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  lastSentAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
}, {
  tableName: 'campaigns',
  timestamps: true,
  indexes: [
    { fields: ['brandId'] },
    { fields: ['catalogueId'] },
    { fields: ['status'] },
    { fields: ['startDate', 'endDate'] },
  ],
});

export default Campaign;
