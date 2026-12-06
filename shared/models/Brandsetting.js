import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const BrandSetting = sequelize.define('BrandSetting', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true,  // ek brand ki ek hi setting
    },
    parentId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
    // SMTP
    smtpHost: { type: DataTypes.STRING, allowNull: true },
    smtpPort: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 587 },
    smtpSecure: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false },
    smtpUser: { type: DataTypes.STRING, allowNull: true },
    smtpPass: { type: DataTypes.STRING, allowNull: true },
    smtpFromName: { type: DataTypes.STRING, allowNull: true },
    smtpFromEmail: { type: DataTypes.STRING, allowNull: true },
    // Microsite
    micrositeBaseUrl: { type: DataTypes.STRING, allowNull: true },

    // ── Brand Details ──────────────────────────
    brandName: { type: DataTypes.STRING, allowNull: true },
    siteLogoUrl: { type: DataTypes.STRING, allowNull: true },
    pdfFrontPage: { type: DataTypes.STRING, allowNull: true },

    // ── Site Identity ──────────────────────────
    siteTitle: { type: DataTypes.STRING, allowNull: true },
    faviconUrl: { type: DataTypes.STRING, allowNull: true },
    tagline: { type: DataTypes.STRING, allowNull: true },
    siteEmail: { type: DataTypes.STRING, allowNull: true },
    additionalEmails: { type: DataTypes.ARRAY(DataTypes.STRING), defaultValue: [] },

    // ── Payment Gateway (Razorpay) ─────────────
    gatewayName: { type: DataTypes.STRING, allowNull: true },
    razorpayKeyId: { type: DataTypes.STRING, allowNull: true },
    razorpayKeySecret: { type: DataTypes.STRING, allowNull: true },

    // ── Third Party API ────────────────────────
    thirdPartyApiUrl: { type: DataTypes.STRING, allowNull: true },
    thirdPartyApiKey: { type: DataTypes.STRING, allowNull: true },
    internalApiSecretKey: { type: DataTypes.STRING, allowNull: true },

    // ── Theme Colors ───────────────────────────
    sidebarBg: { type: DataTypes.STRING(20), defaultValue: '#5F3A2D' },
    sidebarText: { type: DataTypes.STRING(20), defaultValue: '#FCFCFC' },
    headerBg: { type: DataTypes.STRING(20), defaultValue: '#5F3A2D' },
    headerText: { type: DataTypes.STRING(20), defaultValue: '#FFFFFF' },
    primaryButton: { type: DataTypes.STRING(20), defaultValue: '#5F3A2D' },
    primaryHover: { type: DataTypes.STRING(20), defaultValue: '#AEDBD4' },
    secondaryButton: { type: DataTypes.STRING(20), defaultValue: '#BE4D2E' },
    secondaryHover: { type: DataTypes.STRING(20), defaultValue: '#D97414' },

    // ── Meta ───────────────────────────────────
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'brand_settings',
    timestamps: true,
});

export default BrandSetting;