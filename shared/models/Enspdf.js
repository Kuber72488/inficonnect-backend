import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ── ENS PDFs ─────────────────────────────────────────────────────────
const EnsPdf = sequelize.define('EnsPdf', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    ensId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },

    // ── Content ──────────────────────────────
    title: { type: DataTypes.STRING, allowNull: false },
    content: { type: DataTypes.TEXT, allowNull: true }, // pdf body text

    // ── Editable style ───────────────────────
    backgroundColor: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '#FFFFFF' },
    textColor: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '#000000' },
    textSize: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 12 },

    // ── Generated file ───────────────────────
    fileUrl: { type: DataTypes.STRING, allowNull: true },

    // ── Meta ──────────────────────────────────
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'ens_pdfs',
    timestamps: true,
    indexes: [
        { fields: ['ensId'] },
    ],
});

export default EnsPdf;