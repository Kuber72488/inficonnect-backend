import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Plan = sequelize.define('Plan', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    // ── Brand & Parent ─────────────────────────
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    parentId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    // ── Visibility ──────────────────────────────
    // targetBrandId set  -> plan is PRIVATE, only that brand can see/buy it
    // targetBrandId null -> plan is PUBLIC, visible to all brands / landing page
    targetBrandId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
    visibility: {
        type: DataTypes.ENUM('public', 'private'),
        allowNull: false,
        defaultValue: 'public',
    },

    // ── Plan Identity ──────────────────────────
    name: {
        type: DataTypes.STRING,
        allowNull: false,
    },
    slug: {
        type: DataTypes.STRING,
        allowNull: false,
    },
    type: {
        type: DataTypes.STRING,       // free text; 'CUSTOM' = brand-specific private plan
        allowNull: true,
    },

    // ── Pricing ────────────────────────────────
    price: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0,
        get() {
            const raw = this.getDataValue('price');
            if (raw === null || raw === undefined) return raw;
            const num = Number(raw);
            return isNaN(num) ? raw : num;
        },
    },
    currency: {
        type: DataTypes.STRING(10),
        allowNull: false,
        defaultValue: 'INR',
    },
    billingCycle: {
        type: DataTypes.ENUM('monthly', 'quarterly', 'yearly', 'one_time'),
        allowNull: false,
        defaultValue: 'monthly',
    },

    // ── Features (dynamic — unlimited items) ──
    // Each item: { title: string, enabled: boolean }
    features: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
    },

    // ── Limits (numbers only — kitna allow hoga) ─
    // store: max number of stores this plan lets the brand create
    // usage: max number of microsite clicks/visits allowed for this plan
    store: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
    usage: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    // ── Flags ──────────────────────────────────
    // Plan ka `status` field hata diya gaya hai — DB column abhi bhi hai
    // (default 'active'), lekin model/logic ab usko use nahi karta.
    recommended: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
    },

    // ── Meta ───────────────────────────────────
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'plans',
    timestamps: true,
    indexes: [
        { fields: ['brandId'] },
        { fields: ['brandId', 'slug'], unique: true },  // ek brand me unique slug
        { fields: ['targetBrandId'] },
    ],
});

export default Plan;