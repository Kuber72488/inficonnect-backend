import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Integration = sequelize.define(
  'Integration',
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },

    brandId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },

    parentId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },

    domainName: {
      type: DataTypes.STRING,
      allowNull: false,
    },

    token: {
      type: DataTypes.TEXT,
      allowNull: false,
    },

    platform: {
      type: DataTypes.STRING,
      allowNull: false, 
    },

    brandDetails: {
      type: DataTypes.JSONB,
      allowNull: true,
    },

    autoSyncEnabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },

    syncInterval: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'daily',
    },

    lastSyncedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },

    autoSyncEnabledAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },

    status: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'active', // 'active' or 'inactive'
    },
  },
  {
    tableName: 'integrations',
    timestamps: true,
    indexes: [
      // ONE BRAND = ONE INTEGRATION RECORD — enforced at the DB level so a
      // brand can never end up with more than one row, regardless of domain.
      {
        unique: true,
        fields: ['brandId'],
        name: 'integrations_brand_id_unique'
      }
    ]
  }
);

export default Integration;