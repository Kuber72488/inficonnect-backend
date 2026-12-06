import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Role = sequelize.define('Role', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING(100),
    allowNull: false,
    validate: { notEmpty: true },
  },
  type: {
    type: DataTypes.STRING(50),
    allowNull: false
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,        // ✅ create hone pe by default active
  },
  createdBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
  tableName: 'roles',
  timestamps: true,
  indexes: [
    { unique: true, fields: ['name', 'brandId'], name: 'unique_role_per_brand' },
  ],
});

export default Role;