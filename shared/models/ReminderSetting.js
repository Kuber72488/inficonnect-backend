import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const ReminderSetting = sequelize.define('ReminderSetting', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    staffId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    // null = global setting, set = catalogue-level override
    catalogueId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        defaultValue: null,
    },
    // 'minutes' ya 'days'
    unit: {
        type: DataTypes.ENUM('minutes', 'days'),
        allowNull: false,
        defaultValue: 'days',
    },
    value: {
        type: DataTypes.INTEGER,
        allowNull: false,
        comment: 'e.g. 2 days baad ya 30 minutes baad',
    },
    isActive: {
        type: DataTypes.BOOLEAN,
        defaultValue: true,
    },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'reminder_settings',
    timestamps: true,
});

export default ReminderSetting;