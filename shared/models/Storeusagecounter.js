import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ── StoreUsageCounter ───────────────────────────────────────────────────
// Ek row per (brandId, storeId) — "ye microsite kitni baar hit hui" ka
// running total. MicrositeHit (log) table se har hit pe +1 hota hai.
// Dashboard yahi table read karta hai — taaki har page-load pe millions
// rows wali log table COUNT(*) na karni pade.
const StoreUsageCounter = sequelize.define('StoreUsageCounter', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    storeId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },

    hitCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    lastHitAt: {
        type: DataTypes.DATE,
        allowNull: true,
    },

}, {
    tableName: 'store_usage_counters',
    timestamps: true,
    indexes: [
        { fields: ['brandId', 'storeId'], unique: true },
    ],
});

export default StoreUsageCounter;