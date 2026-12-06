import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ── ENS Mail Settings (Gmail/SMTP) ─────────────────────────────────────────
// Ye settings sirf "ens" userType ke liye hai (platform-level, brand-level nahi)
// isliye ensId store hota hai, brandId nahi.
const EnsMailSetting = sequelize.define('EnsMailSetting', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    ensId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true, // ek ens ki ek hi mail setting
    },

    // ── SMTP / Mail Provider ────────────────────
    host: { type: DataTypes.STRING, allowNull: true },
    port: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 587 },
    username: { type: DataTypes.STRING, allowNull: true },
    password: { type: DataTypes.STRING, allowNull: true },
    fromEmail: { type: DataTypes.STRING, allowNull: true },
    fromName: { type: DataTypes.STRING, allowNull: true },
    secure: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false }, // false = TLS, true = SSL
    service: { type: DataTypes.STRING, allowNull: true, defaultValue: 'gmail' }, // gmail, outlook, sendgrid, custom
    enabled: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: true },
    autoSend: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: true },

    // ── Meta ───────────────────────────────────
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'ens_mail_settings',
    timestamps: true,
});

export default EnsMailSetting;