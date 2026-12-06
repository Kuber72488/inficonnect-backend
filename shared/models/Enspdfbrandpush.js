import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const EnsPdfBrandPush = sequelize.define('EnsPdfBrandPush', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    ensPdfId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },

    // ── Independent copy of content/style for this brand ─────────────
    title: { type: DataTypes.STRING, allowNull: true },
    content: { type: DataTypes.TEXT, allowNull: true },
    backgroundColor: { type: DataTypes.STRING(20), allowNull: true },
    textColor: { type: DataTypes.STRING(20), allowNull: true },
    textSize: { type: DataTypes.INTEGER, allowNull: true },
    fileUrl: { type: DataTypes.STRING, allowNull: true },

    pushedAt: { type: DataTypes.DATE, allowNull: true },
    pushedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'ens_pdf_brand_pushes',
    timestamps: true,
    indexes: [
        { fields: ['ensPdfId', 'brandId'], unique: true },
        { fields: ['brandId'] },
    ],
});

export default EnsPdfBrandPush;