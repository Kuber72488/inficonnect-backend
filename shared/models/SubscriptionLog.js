import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ── SubscriptionLog ──────────────────────────────────────────────────────────
// Har plan/subscription event ka activity record — frontend history display ke
// liye. BillingTransaction se alag hai: wo billing/invoice ke liye hai, ye
// user-facing subscription activity timeline ke liye.
//
// idempotencyKey format:
//   Razorpay flows:  "${razorpayOrderId}:${action}"
//   Manual flows:    "manual_${planOrderId}:${action}"
// Isse duplicate webhook/retry logs safe tarike se skip hoti hain.
const SubscriptionLog = sequelize.define('SubscriptionLog', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },

    planId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    planOrderId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    planUsageId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    action: {
        type: DataTypes.ENUM(
            'PLAN_PURCHASED',
            'SUBSCRIPTION_CREATED',
            'SUBSCRIPTION_ACTIVATED',
            'SUBSCRIPTION_RENEWED',
            'PLAN_UPGRADED',
            'PLAN_DOWNGRADED',
            'SUBSCRIPTION_CANCELLED',
            'SUBSCRIPTION_EXPIRED',
            'PAYMENT_SUCCESS',
            'PAYMENT_FAILED',
        ),
        allowNull: false,
    },

    status: {
        type: DataTypes.ENUM('success', 'failed', 'pending', 'cancelled'),
        defaultValue: 'success',
        allowNull: false,
    },

    amount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
    },

    currency: {
        type: DataTypes.STRING(10),
        defaultValue: 'INR',
        allowNull: true,
    },

    // Free-form extra context: planName, billingCycle, razorpayPaymentId, etc.
    meta: {
        type: DataTypes.JSON,
        allowNull: true,
    },

    // Event-specific unique key for idempotency / duplicate prevention.
    // Format: "${razorpayOrderId}:${action}" or "manual_${orderId}:${action}"
    idempotencyKey: {
        type: DataTypes.STRING(255),
        allowNull: true,
        unique: true,
    },

    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'subscription_logs',
    timestamps: true,
    indexes: [
        { fields: ['brandId'] },
        { fields: ['planId'] },
        { fields: ['action'] },
        { fields: ['status'] },
        { fields: ['brandId', 'createdAt'] },
    ],
});

export default SubscriptionLog;
