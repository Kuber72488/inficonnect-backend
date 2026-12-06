import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ─────────────────────────────────────────────────────────────────────────
// EmailTemplate — brand-scoped email templates (Welcome Email, OTP, etc.)
// "html" me {{variable}} jaisi placeholders daal sakte ho, jo send-manual
// call ke waqt "variables" object se replace ho jaati hain.
// ─────────────────────────────────────────────────────────────────────────
const EmailTemplate = sequelize.define('EmailTemplate', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    name: {
        type: DataTypes.STRING(150),
        allowNull: false,
        validate: { notEmpty: true },
    },
    subject: {
        type: DataTypes.STRING(255),
        allowNull: false,
    },
    html: {
        type: DataTypes.TEXT,
        allowNull: false,
    },
    type: {
        type: DataTypes.STRING(50),
        allowNull: false,
        defaultValue: 'general', // e.g. "welcome", "otp", "invoice" — free text, jo bhi brand chahe
    },
    status: {
        type: DataTypes.ENUM('active', 'inactive'),
        allowNull: false,
        defaultValue: 'active',
    },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'email_templates',
    timestamps: true,
    indexes: [
        { unique: true, fields: ['brandId', 'name'] },
        { fields: ['brandId', 'type'] },
    ],
});

export default EmailTemplate;