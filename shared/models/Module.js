import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Module = sequelize.define('Module', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    name: {
        type: DataTypes.STRING(100),
        allowNull: false,
        unique: true,
        validate: { notEmpty: true },
    },
    description: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    isActive: {
        type: DataTypes.BOOLEAN,
        defaultValue: true,
    },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'modules',
    timestamps: true,
});

export default Module;