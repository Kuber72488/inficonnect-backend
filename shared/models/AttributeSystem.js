import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ─────────────────────────────────────────────────────────────────────────
// DYNAMIC ATTRIBUTE SYSTEM — Clothing & Jewellery
// Sab 4 tables ek hi file me — sirf organization ke liye ek sath rakhe hain,
// associations shared/models/index.js me hoti hain (waise hi jaise baaki
// models ke sath hota hai).
//
// ⚠️ STRICTLY BRAND-SCOPED: brandId har jagah allowNull:false hai. Koi bhi
// "global / default" record nahi hota — jo brand jo category/attribute/value
// create karega, sirf usी brand ko wo dikhega. Ek brand (e.g. Tanishq) ka
// data kisi doosre brand (e.g. Snitch) ko kabhi bhi dikhai nahi dega.
// ─────────────────────────────────────────────────────────────────────────

// ── 1) AttributeCategory — e.g. "Finger Rings", "Shirts", "Sarees" ───────
export const AttributeCategory = sequelize.define('AttributeCategory', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    brandId: { type: DataTypes.INTEGER, allowNull: false },
    industry: { type: DataTypes.ENUM('jewellery', 'clothing'), allowNull: false },
    name: { type: DataTypes.STRING(100), allowNull: false, validate: { notEmpty: true } },
    code: { type: DataTypes.STRING(100), allowNull: false }, // slug, e.g. "finger_rings"
    parentId: { type: DataTypes.INTEGER, allowNull: true },  // self-ref sub-category
    icon: { type: DataTypes.STRING(50), allowNull: true },
    displayOrder: { type: DataTypes.INTEGER, defaultValue: 0 },
    isActive: { type: DataTypes.BOOLEAN, defaultValue: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'attribute_categories',
    timestamps: true,
    indexes: [
        { unique: true, fields: ['brandId', 'code'] },
        { fields: ['brandId', 'industry'] },
    ],
});

// ── 2) Attribute — e.g. "Ring Size", "Metal Type", "Fabric" ──────────────
export const Attribute = sequelize.define('Attribute', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    brandId: { type: DataTypes.INTEGER, allowNull: false },
    industry: { type: DataTypes.ENUM('jewellery', 'clothing', 'both'), allowNull: false, defaultValue: 'both' },
    name: { type: DataTypes.STRING(100), allowNull: false, validate: { notEmpty: true } },
    code: { type: DataTypes.STRING(100), allowNull: false }, // slug, e.g. "ring_size"
    inputType: { type: DataTypes.ENUM('dropdown', 'multiselect', 'text', 'number', 'boolean'), allowNull: false, defaultValue: 'dropdown' },
    unit: { type: DataTypes.STRING(20), allowNull: true }, // e.g. "inch", "gram"
    isRequired: { type: DataTypes.BOOLEAN, defaultValue: false },
    displayOrder: { type: DataTypes.INTEGER, defaultValue: 0 },
    isActive: { type: DataTypes.BOOLEAN, defaultValue: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'attributes',
    timestamps: true,
    indexes: [
        { unique: true, fields: ['brandId', 'code'] },
        { fields: ['brandId', 'industry'] },
    ],
});

// ── 3) AttributeValue — actual dropdown option, e.g. "Ring Size 8" ───────
// Koi bhi brand-user isme naya value add kar sakta hai (yehi wo table hai
// jo "koi add krega tabhi dropdown me value aayegi" wali requirement solve
// karti hai) — sirf apni brandId ke andar.
export const AttributeValue = sequelize.define('AttributeValue', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    attributeId: { type: DataTypes.INTEGER, allowNull: false },
    brandId: { type: DataTypes.INTEGER, allowNull: false },
    value: { type: DataTypes.STRING(150), allowNull: false, validate: { notEmpty: true } },
    displayOrder: { type: DataTypes.INTEGER, defaultValue: 0 },
    isActive: { type: DataTypes.BOOLEAN, defaultValue: true },
    isCustom: { type: DataTypes.BOOLEAN, defaultValue: false }, // "+ Other" se runtime me staff ne add kiya
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'attribute_values',
    timestamps: true,
    indexes: [
        { fields: ['attributeId'] },
        { fields: ['brandId'] },
    ],
});

// ── 4) CategoryAttribute — join: category ke liye kaunse attributes ──────
export const CategoryAttribute = sequelize.define('CategoryAttribute', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    categoryId: { type: DataTypes.INTEGER, allowNull: false },
    attributeId: { type: DataTypes.INTEGER, allowNull: false },
    isRequired: { type: DataTypes.BOOLEAN, defaultValue: false }, // category-level override
    displayOrder: { type: DataTypes.INTEGER, defaultValue: 0 },
}, {
    tableName: 'category_attributes',
    timestamps: true,
    indexes: [
        { unique: true, fields: ['categoryId', 'attributeId'] },
    ],
});