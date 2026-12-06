import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ── Notification (ENS Platform Dashboard) ──────────────────────────────────
// Platform-level notifications for ENS Dashboard (Contact Requests, Brands, etc.)
// with persistence, read/unread tracking, and date filtering.
const Notification = sequelize.define('Notification', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    module: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: 'e.g. Contact Requests, Brands',
    },

    event: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: 'e.g. contact:created, brand:onboarded, brand:updated, etc.',
    },

    title: {
        type: DataTypes.STRING,
        allowNull: false,
    },

    message: {
        type: DataTypes.TEXT,
        allowNull: false,
    },

    data: {
        type: DataTypes.JSONB,
        allowNull: true,
        defaultValue: {},
    },

    isRead: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
        allowNull: false,
    },

    readAt: {
        type: DataTypes.DATE,
        allowNull: true,
    },

    actorId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    actorEmail: {
        type: DataTypes.STRING,
        allowNull: true,
    },
}, {
    tableName: 'notifications',
    timestamps: true,
    indexes: [
        { fields: ['module'] },
        { fields: ['isRead'] },
        { fields: ['createdAt'] },
    ],
});

export default Notification;
