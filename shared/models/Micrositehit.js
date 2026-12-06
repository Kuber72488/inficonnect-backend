import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ── MicrositeHit ────────────────────────────────────────────────────────
// Har baar jab koi visitor brand ka microsite/shared catalogue browser me
// khole, ek row yahan bnegi. Ye RAW LOG hai (audit trail) — StoreUsageCounter
// (fast aggregate) isi table se derive/sync hota hai. Log table ko kabhi
// edit nahi karte, sirf insert.
const MicrositeHit = sequelize.define('MicrositeHit', {
    id: {
        type: DataTypes.BIGINT,
        autoIncrement: true,
        primaryKey: true,
    },

    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    storeId: {
        type: DataTypes.INTEGER,
        allowNull: false, // ek microsite = ek store
    },
    planUsageId: {
        type: DataTypes.INTEGER,
        allowNull: true, // jis plan-cycle me hit hua, reporting/rollover ke liye
    },

    // ── Request meta (jitna mil jaye, best-effort) ─────────────────────
    ip: {
        type: DataTypes.STRING,
        allowNull: true,
    },
    userAgent: {
        type: DataTypes.STRING(512),
        allowNull: true,
    },
    referrer: {
        type: DataTypes.STRING(512),
        allowNull: true,
    },
    path: {
        type: DataTypes.STRING(255),
        allowNull: true, // e.g. '/microsite', '/catalogue/:id' — kaunsa page hit hua
    },

}, {
    tableName: 'microsite_hits',
    timestamps: true,
    updatedAt: false, // log row kabhi update nahi hoti, sirf insert
    indexes: [
        { fields: ['brandId', 'storeId'] },
        { fields: ['brandId', 'createdAt'] },
        { fields: ['storeId', 'createdAt'] },
    ],
});

export default MicrositeHit;