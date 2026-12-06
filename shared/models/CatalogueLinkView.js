import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ─────────────────────────────────────────────────────────────────────────
// CatalogueLinkView — one row per catalogue-share-link OPEN by a customer.
// Unlike "MicrositeHit" (which dedupes to one row per customer+link, used
// for the "linksViewed" unique-views KPI), this is a raw insert-only log:
// the SAME customer opening the SAME catalogue link 5 times creates 5 rows.
// Powers the detailed "catalogueLinkViews" analytics on the dashboard.
// ─────────────────────────────────────────────────────────────────────────
const CatalogueLinkView = sequelize.define('CatalogueLinkView', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    catalogueId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    customerId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    viewedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
    },
}, {
    tableName: 'catalogue_link_views',
    timestamps: true,
    updatedAt: false, // log row, never updated after insert
    indexes: [
        { fields: ['brandId', 'catalogueId'] },
        { fields: ['catalogueId', 'customerId'] },
        { fields: ['brandId', 'createdAt'] },
    ],
});

export default CatalogueLinkView;
