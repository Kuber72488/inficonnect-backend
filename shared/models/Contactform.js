import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const ContactForm = sequelize.define('ContactForm', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    // ── Form Fields ───────────────────────────────────
    name: {
        type: DataTypes.STRING(100),
        allowNull: false,
    },
    email: {
        type: DataTypes.STRING(150),
        allowNull: false,
        validate: { isEmail: true },
    },
    contactNumber: {
        type: DataTypes.STRING(20),
        allowNull: false,
    },
    companyName: {
        type: DataTypes.STRING(200),
        allowNull: false,
    },
    notes: {
        type: DataTypes.STRING(200),
        allowNull: false,
    },
    reason: {
        type: DataTypes.STRING(200),
        allowNull: true,
    },

    // ── ENS Internal Fields ───────────────────────────
    contacted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
        allowNull: false,
    },
    internalNotes: {
        type: DataTypes.TEXT,
        allowNull: true,
    },

    // ── Brand Linkage ─────────────────────────────────
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
    parentId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    // ── Status ────────────────────────────────────────
    isActive: {
        type: DataTypes.BOOLEAN,
        defaultValue: true,
    },

    // ── Meta ──────────────────────────────────────────
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'contact_forms',
    timestamps: true,
});

export default ContactForm;