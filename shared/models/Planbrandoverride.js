import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const PlanBrandOverride = sequelize.define('PlanBrandOverride', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    planId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },

    // ── Overridable fields (sab optional — jo null/undefined hai
    //    wo base Plan ki value hi use karega) ─────────────────────
    name: { type: DataTypes.STRING, allowNull: true },
    price: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: true,
        get() {
            const raw = this.getDataValue('price');
            if (raw === null || raw === undefined) return raw;
            const num = Number(raw);
            return isNaN(num) ? raw : num;
        },
    },
    currency: { type: DataTypes.STRING(10), allowNull: true },
    billingCycle: { type: DataTypes.ENUM('monthly', 'quarterly', 'yearly', 'one_time'), allowNull: true },
    features: { type: DataTypes.JSONB, allowNull: true },
    store: { type: DataTypes.INTEGER, allowNull: true },
    usage: { type: DataTypes.INTEGER, allowNull: true },
    recommended: { type: DataTypes.BOOLEAN, allowNull: true },

    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'plan_brand_overrides',
    timestamps: true,
    indexes: [
        { fields: ['planId', 'brandId'], unique: true }, // ek brand ka ek hi override per plan
        { fields: ['brandId'] },
    ],
});

export default PlanBrandOverride;