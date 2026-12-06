import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Appointment = sequelize.define('Appointment', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    // Customer linked via email → Customer model se uthaya jayega
    customerId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    // Kis catalogue ke liye appointment book hui hai. Ek catalogue ke liye
    // ek hi active (pending/confirmed) appointment allowed hai — dobara book
    // nahi ho sakta jab tak purani cancel/completed na ho jaye.
    catalogueId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
    date: {
        type: DataTypes.DATEONLY,
        allowNull: false,
    },
    time: {
        type: DataTypes.TIME,
        allowNull: false,
    },
    endTime: {
        type: DataTypes.TIME,
        allowNull: true,
    },
    note: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    // Multiple products (optional) — array of { productId, variantId? }
    products: {
        type: DataTypes.JSONB,
        allowNull: true,
        defaultValue: [],
        comment: 'Array of { productId, variantId? } objects',
    },
    status: {
        type: DataTypes.ENUM('pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'closed'),
        defaultValue: 'pending',
    },
    // Staff reject karte waqt note dena zaroori hai — customer ko dikhta hai
    rejectionNote: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    rejectedAt: {
        type: DataTypes.DATE,
        allowNull: true,
    },
    // Reject hone ke baad customer ek hi baar reschedule kar sakta hai.
    // Naya appointment purane wale ko rescheduledFromId se link karta hai.
    rescheduleCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    // Staff reject ke saath naya date/time suggest kar sakta hai (optional)
    suggestedDate: {
        type: DataTypes.DATEONLY,
        allowNull: true,
    },
    suggestedTime: {
        type: DataTypes.TIME,
        allowNull: true,
    },
    rescheduledFromId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
    staffId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    storeId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'appointments',
    timestamps: true,
});

export default Appointment;