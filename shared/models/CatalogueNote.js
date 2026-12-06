import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const CatalogueNote = sequelize.define('CatalogueNote', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  title: {
    type: DataTypes.STRING(200),
    allowNull: false,   // e.g. "Winter Sale Note", "Festival Greeting"
  },
  content: {
    type: DataTypes.TEXT,
    allowNull: false,   // actual note text jo catalogue me jayega
  },
  isDefault: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,  // sirf ek note default hoga per brand
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  createdBy: { type: DataTypes.INTEGER, allowNull: true },
  updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
  tableName: 'catalogue_notes',
  timestamps: true,
});

export default CatalogueNote;
