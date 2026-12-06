import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const StoreUser = sequelize.define('StoreUser', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },

  storeId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },

  storeCode: {
    type: DataTypes.STRING,
    allowNull: false,
  },

  userId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },

  userName: {
    type: DataTypes.STRING,
    allowNull: false,
  },

  userEmail: {
    type: DataTypes.STRING,
    allowNull: false,
  },

  userType: {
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

  assignedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },

  assignedByEmail: {
    type: DataTypes.STRING,
    allowNull: true,
  },
}, {
  tableName: 'store_users',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['storeId', 'userId']
    },
    {
      fields: ['brandId']
    },
    {
      fields: ['userType']
    }
  ]
});

export default StoreUser;
