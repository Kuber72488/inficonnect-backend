import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const UserRole = sequelize.define('UserRole', {
  userId: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
  roleId: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
  assignedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
  tableName: 'user_roles',
  timestamps: true,
});

export default UserRole;