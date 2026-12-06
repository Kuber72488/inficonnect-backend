import { DataTypes } from 'sequelize';
import crypto from 'crypto';
import sequelize from '../config/database.js';

const Customer = sequelize.define('Customer', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    // Storefront (cart/wishlist/checkout) identity token — customer login/JWT
    // ke bagair bhi customer ko identify karne ke liye. Auto-generate hota
    // hai (hook neeche) jab bhi koi naya customer create hota hai, chahe
    // manager-service se ho ya kahin aur se — isliye alag se set karne ki
    // zaroorat nahi.
    token: {
        type: DataTypes.STRING(64),
        allowNull: true,
        unique: true,
    },
    name: {
        type: DataTypes.STRING(100),
        allowNull: false,
    },
    email: {
        type: DataTypes.STRING(150),
        allowNull: true,
        validate: { isEmail: true },
    },
    phone: {
        type: DataTypes.STRING(50),
        allowNull: true,
    },
    address: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    // Structured Address
    street: { type: DataTypes.STRING, allowNull: true },
    city: { type: DataTypes.STRING, allowNull: true },
    state: { type: DataTypes.STRING, allowNull: true },
    pincode: { type: DataTypes.STRING, allowNull: true },
    companyName: { type: DataTypes.STRING, allowNull: true },

    // Primary Contact & Clienteling
    preferredLanguage: { type: DataTypes.STRING, allowNull: true },
    preferredCatalogChannel: { type: DataTypes.STRING, allowNull: true },
    vipTier: { type: DataTypes.STRING, allowNull: true },
    preferredStoreBranch: { type: DataTypes.STRING, allowNull: true },

    // Catalog Category
    catalogCategory: { type: DataTypes.STRING, allowNull: true },

    // Jewelry Preferences
    goldPurity: { type: DataTypes.STRING, allowNull: true },
    gemstonePreference: { type: DataTypes.STRING, allowNull: true },
    aestheticCollection: { type: DataTypes.STRING, allowNull: true },
    favoriteColors: { type: DataTypes.JSONB, defaultValue: [] },

    // Jewelry Size Profile
    ringSize: { type: DataTypes.STRING, allowNull: true },
    bangleSize: { type: DataTypes.STRING, allowNull: true },
    necklaceLength: { type: DataTypes.STRING, allowNull: true },
    earringStyle: { type: DataTypes.STRING, allowNull: true },
    braceletSize: { type: DataTypes.STRING, allowNull: true },

    // Apparel Size Profile
    topSize: { type: DataTypes.STRING, allowNull: true },
    bottomSize: { type: DataTypes.STRING, allowNull: true },
    fitPreference: { type: DataTypes.STRING, allowNull: true },

    // Purchase Intelligence
    lastPurchasedItem: { type: DataTypes.STRING, allowNull: true },
    lastBuyGoldKaratage: { type: DataTypes.STRING, allowNull: true },
    lastPurchaseDate: { type: DataTypes.DATEONLY, allowNull: true },
    lastPurchasePrice: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
    lifetimeSpendCapacity: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
    targetBudgetSegment: { type: DataTypes.STRING, allowNull: true },

    // Occasion Information
    gender: { type: DataTypes.STRING, allowNull: true },
    dateOfBirth: { type: DataTypes.DATEONLY, allowNull: true },
    weddingAnniversary: { type: DataTypes.DATEONLY, allowNull: true },
    upcomingTargetOccasion: { type: DataTypes.STRING, allowNull: true },

    // Map Location
    latitude: { type: DataTypes.DECIMAL(10, 8), allowNull: true },
    longitude: { type: DataTypes.DECIMAL(11, 8), allowNull: true },

    // Stylist Notes
    stylistRemarks: { type: DataTypes.TEXT, allowNull: true },

    // Shopify Integration
    shopify_customer_id: { type: DataTypes.STRING, allowNull: true },
    platform: { type: DataTypes.STRING, defaultValue: 'shopify', allowNull: true },

    staffId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    storeId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
    isActive: {
        type: DataTypes.BOOLEAN,
        defaultValue: true,
    },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'customers',
    timestamps: true,
    indexes: [
        {
            unique: true,
            fields: ['brandId', 'storeId', 'phone'],
            where: { storeId: { [sequelize.Sequelize.Op.ne]: null } }
        },
        {
            unique: true,
            fields: ['brandId', 'phone'],
            where: { storeId: null }
        },
        {
            unique: true,
            fields: ['brandId', 'storeId', 'email'],
            where: { storeId: { [sequelize.Sequelize.Op.ne]: null }, email: { [sequelize.Sequelize.Op.ne]: null } }
        },
        {
            unique: true,
            fields: ['brandId', 'email'],
            where: { storeId: null, email: { [sequelize.Sequelize.Op.ne]: null } }
        },
        {
            unique: true,
            fields: ['brandId', 'storeId', 'shopify_customer_id'],
            where: { storeId: { [sequelize.Sequelize.Op.ne]: null }, shopify_customer_id: { [sequelize.Sequelize.Op.ne]: null } }
        },
        {
            unique: true,
            fields: ['brandId', 'shopify_customer_id'],
            where: { storeId: null, shopify_customer_id: { [sequelize.Sequelize.Op.ne]: null } }
        }
    ],
    hooks: {
        // ✅ Har naye customer ko storefront token mil jaye — cart/wishlist/
        // checkout APIs isi token se customer identify karti hain.
        beforeValidate: (customer) => {
            if (!customer.token) {
                customer.token = crypto.randomUUID();
            }
        },
    },
});

export default Customer;