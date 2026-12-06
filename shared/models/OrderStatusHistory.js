import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ─────────────────────────────────────────────────────────────────────────
// OrderStatusHistory — insert-only audit log, one row per status change
// (created only when status is UPDATED via PUT, never on order creation).
// Powers the statusHistory list shown alongside GET all-orders / by-id.

const OrderStatusHistory = sequelize.define('OrderStatusHistory', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    orderId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    previousStatus: {
        type: DataTypes.STRING(20),
        allowNull: true,
    },
    newStatus: {
        type: DataTypes.STRING(20),
        allowNull: false,
    },
    changedBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
}, {
    tableName: 'order_status_histories',
    timestamps: true,
    updatedAt: false, // log row, never updated after insert
    indexes: [
        { fields: ['orderId', 'createdAt'] },
    ],
});

export default OrderStatusHistory;
