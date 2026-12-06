import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const ReminderLog = sequelize.define('ReminderLog', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    catalogueId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    customerId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    staffId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    sentAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
    },
    status: {
        type: DataTypes.ENUM('sent', 'failed'),
        defaultValue: 'sent',
    },
    error: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
}, {
    tableName: 'reminder_logs',
    timestamps: true,
});

export default ReminderLog;