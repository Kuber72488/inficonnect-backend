import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const PlanUsage = sequelize.define('PlanUsage', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true, // ek brand ka ek hi active usage record
    },
    parentId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    planId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    planOrderId: {
        type: DataTypes.INTEGER,
        allowNull: true, // jis PlanOrder se ye plan activate hua
    },

    // ── Store limit ────────────────────────────
    storeLimit: {
        type: DataTypes.INTEGER,
        allowNull: true, // null = unlimited
    },
    storeUsed: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },

    // ── Usage (microsite clicks) limit ─────────
    usageLimit: {
        type: DataTypes.INTEGER,
        allowNull: true, // null = unlimited
    },
    usageUsed: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },

    startDate: {
        type: DataTypes.DATE,
        allowNull: true,
    },
    endDate: {
        type: DataTypes.DATE,
        allowNull: true,
    },

    status: {
        type: DataTypes.ENUM('active', 'expired', 'exhausted', 'cancelled'),
        defaultValue: 'active',
    },

    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'plan_usages',
    timestamps: true,
    indexes: [
        { fields: ['brandId'], unique: true },
        { fields: ['planId'] },
    ],
});

export default PlanUsage;