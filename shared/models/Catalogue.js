import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Catalogue = sequelize.define('Catalogue', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING(200),
    allowNull: false,
  },
  customerId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  staffId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  storeId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  // Har share pe naya UUID — purana automatically invalid
  shareToken: {
    type: DataTypes.UUID,
    allowNull: true,
    unique: true,
  },
  sharedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  note: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  createdBy: { type: DataTypes.INTEGER, allowNull: true },
  updatedBy: { type: DataTypes.INTEGER, allowNull: true },
  sharedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
    field: 'sharedby'
  },
  shareTokenExpiresAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  shareTokenNeverExpires: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  // Generated lookbook PDF ka permanent Cloudinary URL — create/share ke
  // waqt set hota hai, taaki catalogue list se dobara khole pe bhi dikhe.
  pdfUrl: {
    type: DataTypes.STRING(500),
    allowNull: true,
  },
}, {
  tableName: 'catalogues',
  timestamps: true,
});

export default Catalogue;