import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const NoteConfiguration = sequelize.define('NoteConfiguration', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  brandId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    unique: true, // 1 note configuration per brand
  },
  isNoteEditable: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  createdBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  updatedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
}, {
  tableName: 'note_configurations',
  timestamps: true,
});

export default NoteConfiguration;
