import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Store = sequelize.define('Store', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },

  // Auto Generated
  storeCode: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
  },

  // Needed for uniqueness & searching
  storeEmail: {
    type: DataTypes.STRING,
    allowNull: false,
  },

  storePhone: {
    type: DataTypes.STRING,
    allowNull: false,
  },

  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },

  parentId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },

  storeDetails: {
    type: DataTypes.JSONB,
    allowNull: false,
  },
  staffDetails: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: [],
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  latitude: {
    type: DataTypes.DOUBLE,
    allowNull: true,
  },
  longitude: {
    type: DataTypes.DOUBLE,
    allowNull: true,
  },
  placeId: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  formattedAddress: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  createdBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  updatedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  }

}, {
  tableName: 'stores',
  timestamps: true,

  indexes: [

    // email unique inside one brand
    {
      unique: true,
      fields: ['brandId', 'storeEmail']
    },

    // phone unique inside one brand
    {
      unique: true,
      fields: ['brandId', 'storePhone']
    }

  ]

});

export default Store;
