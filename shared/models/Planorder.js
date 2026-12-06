import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// Har baar jab ek brand (super_admin) plan purchase karta hai,
// ek PlanOrder record banta hai — puri payment detail ke saath.
const PlanOrder = sequelize.define('PlanOrder', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    // ── Who is paying ─────────────────────────
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,       // super_admin ka brandId
    },
    parentId: {
        type: DataTypes.INTEGER,
        allowNull: true,        // ENS ka userId (jo Razorpay creds owner hai)
    },

    // ── Which plan ────────────────────────────
    planId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    planName: {
        type: DataTypes.STRING,
        allowNull: false,       // snapshot at time of purchase
    },
    planSlug: {
        type: DataTypes.STRING,
        allowNull: true,
    },

    // ── Razorpay Order (created on backend) ───
    razorpayOrderId: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true,           // e.g. order_ABC123
    },

    // ── Razorpay Payment (after user pays) ────
    razorpayPaymentId: {
        type: DataTypes.STRING,
        allowNull: true,        // filled after payment success — e.g. pay_XYZ
    },
    razorpaySignature: {
        type: DataTypes.STRING,
        allowNull: true,        // HMAC signature for verification
    },

    // ── Amount ────────────────────────────────
    amount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,       // in INR (or currency below)
    },
    currency: {
        type: DataTypes.STRING(10),
        defaultValue: 'INR',
    },

    // ── Status ────────────────────────────────
    // created   → Razorpay order banaya, payment nahi hua
    // paid      → Payment successful + signature verified
    // failed    → Payment failed
    // refunded  → Refund issued
    status: {
        type: DataTypes.ENUM('created', 'paid', 'failed', 'refunded'),
        defaultValue: 'created',
    },

    // ── Subscription window ───────────────────
    billingCycle: {
        type: DataTypes.STRING,
        allowNull: true,        // 'monthly', 'yearly' etc.
    },
    startDate: {
        type: DataTypes.DATE,
        allowNull: true,
    },
    endDate: {
        type: DataTypes.DATE,
        allowNull: true,
    },
    activatedAt: {
        type: DataTypes.DATE,
        allowNull: true,        // When the plan was activated
    },
    expiresAt: {
        type: DataTypes.DATE,
        allowNull: true,        // When the plan expires (for monthly plans)
    },
    deactivatedAt: {
        type: DataTypes.DATE,
        allowNull: true,        // When the plan was deactivated
    },

    // ── Meta ──────────────────────────────────
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'plan_orders',
    timestamps: true,
    indexes: [
        { fields: ['brandId'] },
        { fields: ['planId'] },
        { fields: ['status'] },
    ],
});

export default PlanOrder;