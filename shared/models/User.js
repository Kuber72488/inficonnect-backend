import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const User = sequelize.define('User', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: { notEmpty: true },
  },
  email: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: { isEmail: true },
  },
  phone: {
    type: DataTypes.STRING(20),
    allowNull: false,
    validate: { notEmpty: true },
  },
  password: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  userType: {
    // ⚠️ Pehle yeh ENUM('ens','super_admin','admin','staff') tha — static.
    // Ab UserType master table se dynamically valid values aayenge,
    // isliye yaha sirf STRING rakha hai. Validation (ki ye type
    // UserType table me exists aur active hai) service layer me hoti hai
    // (see: auth.service.js -> AuthService.register, jo UserType table
    // ke against check karta hai).
    type: DataTypes.STRING(50),
    allowNull: false,
    defaultValue: 'staff',
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  parentId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  createdBy: { type: DataTypes.INTEGER, allowNull: true },
  updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
  tableName: 'users',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['email', 'brandId'],
      name: 'users_email_brandId_unique'
    },
    {
      unique: true,
      fields: ['phone', 'brandId'],
      name: 'users_phone_brandId_unique'
    }
  ]
});

export default User;