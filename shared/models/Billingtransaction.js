import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ── BillingTransaction ──────────────────────────────────────────────────
// Ek row = ek billing event for a brand — plan subscription/cancellation,
// WhatsApp/RCS/Email usage bills, refunds, ya koi manual entry (ENS ki
// taraf se — jab tak un channels ka apna metering system nahi ban jaata).
//
// 'credit' = brand ke account me paisa aaya/consume hua against a plan
//            (ye naming Payment & Billing screen ke purane mock data se
//            match karti hai — subscription/refund = credit, usage bills
//            = debit)
// 'debit'  = brand ne kharch kiya (usage bills, sync charges, etc.)
const BillingTransaction = sequelize.define('BillingTransaction', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },

    category: {
        type: DataTypes.ENUM(
            'plan_subscription',
            'plan_cancellation',
            'whatsapp_topup',
            'rcs_usage',
            'email_usage',
            'shopify_sync',
            'refund',
            'manual',
        ),
        allowNull: false,
    },
    direction: {
        type: DataTypes.ENUM('credit', 'debit'),
        allowNull: false,
    },

    description: {
        type: DataTypes.STRING,
        allowNull: false,
    },
    amount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
    },
    currency: {
        type: DataTypes.STRING(10),
        defaultValue: 'INR',
    },

    status: {
        type: DataTypes.ENUM('success', 'pending', 'failed', 'cancelled'),
        defaultValue: 'success',
    },
    method: {
        type: DataTypes.STRING(30),
        allowNull: true, // 'NEFT', 'UPI', 'Auto', 'Manual', 'Razorpay'
    },

    // Optional link back to the plan order that triggered this row
    // (plan_subscription / plan_cancellation entries)
    planOrderId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    // Free-form extra context (plan name, billing cycle, etc.) — shown on
    // the invoice PDF without needing more columns.
    meta: {
        type: DataTypes.JSON,
        allowNull: true,
    },

    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },

}, {
    tableName: 'billing_transactions',
    timestamps: true,
    indexes: [
        { fields: ['brandId'] },
        { fields: ['brandId', 'status'] },
        { fields: ['brandId', 'category'] },
        { fields: ['brandId', 'createdAt'] },
    ],
});

export default BillingTransaction;