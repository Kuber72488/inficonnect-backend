import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Permission = sequelize.define('Permission', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  roleId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  moduleId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  brandId: { type: DataTypes.INTEGER, allowNull: true },
  canRead: { type: DataTypes.BOOLEAN, defaultValue: false },
  canWrite: { type: DataTypes.BOOLEAN, defaultValue: false },
  canUpdate: { type: DataTypes.BOOLEAN, defaultValue: false },
  canDelete: { type: DataTypes.BOOLEAN, defaultValue: false },
  // ─────────────────────────────────────────────────────────────────────
  // ✅ NAYA FIELD — jab superadmin kisi role ko "Staff"/"Users" jaise
  // module ki permission deta hai, to yaha wo bhi decide kar sakta hai ki
  // us role wale (e.g. admin) sirf KAUNSE userType (UserType.name) ke user
  // create/manage kar sakte hai — e.g. ['support', 'team_lead'].
  // Empty array/null = koi restriction nahi (backward-compatible, purana
  // behaviour: sabhi non-reserved userType allowed).
  // ─────────────────────────────────────────────────────────────────────
  allowedUserTypes: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: [],
  },
}, {
  tableName: 'role_permissions',
  timestamps: true,
  indexes: [
    { unique: true, fields: ['roleId', 'moduleId', 'brandId'], name: 'unique_role_module_brand' },
  ],
});

export default Permission;