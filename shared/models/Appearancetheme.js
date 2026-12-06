import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// AppearanceTheme — har brand ka storefront/microsite theme (colors, fonts, copy, etc.)
const AppearanceTheme = sequelize.define('AppearanceTheme', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    // Preset/theme identifier, e.g. "tanishq-gold"
    themeId: {
        type: DataTypes.STRING,
        allowNull: false,
    },

    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    parentId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    // Storefront/microsite ka apna domain, e.g. "tanishq.co.in" —
    // getByCustomerUrl() isi field se (BrandSetting.micrositeBaseUrl ke
    // fallback ke sath) theme resolve karne me use hota hai, aur admin
    // UI me bhi seedha dikhne/edit hone ke liye yahan rakha hai.
    micrositeDomain: {
        type: DataTypes.STRING,
        allowNull: true,
    },

    // ── identity: { brandName, logoUrl, logoUrlDark, faviconUrl, tagline } ──
    identity: { type: DataTypes.JSONB, allowNull: true, defaultValue: {} },

    // ── colors: { primary, primaryDark, primaryForeground, secondary, ... } ──
    colors: { type: DataTypes.JSONB, allowNull: true, defaultValue: {} },

    // ── typography: { headingFont, bodyFont, headingFontUrl, bodyFontUrl } ──
    typography: { type: DataTypes.JSONB, allowNull: true, defaultValue: {} },

    // ── shape: { radiusSm, radiusMd, radiusLg, radiusFull } ──
    shape: { type: DataTypes.JSONB, allowNull: true, defaultValue: {} },

    // ── copy: { appointmentCtaLabel, addToCartLabel, ... } ──
    copy: { type: DataTypes.JSONB, allowNull: true, defaultValue: {} },

    // ── contact: { whatsappNumber, supportPhone, instagramUrl, websiteUrl } ──
    contact: { type: DataTypes.JSONB, allowNull: true, defaultValue: {} },

    // ── features: { showWishlist, showCart, showOrders, showAppointments, showShareButton, showLocationsButton, showBuyNow } ──
    features: { type: DataTypes.JSONB, allowNull: true, defaultValue: {} },

    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },

    // ── Meta ──
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'appearance_themes',
    timestamps: true,
    indexes: [
        { unique: true, fields: ['brandId'] }, // ek brand ka ek hi active theme record
        { fields: ['parentId'] },
        { fields: ['themeId'] },
    ],
});

export default AppearanceTheme;