'use strict';

// ─────────────────────────────────────────────────────────────────────────
// CatalogueLinkView — one row per catalogue-share-link OPEN by a customer.
// Unlike "microsite_hits" (which dedupes to one row per customer+link for
// the "unique views" KPI), this is a raw log: the SAME customer opening the
// SAME catalogue link 5 times creates 5 rows here. Powers the detailed
// "catalogueLinkViews" analytics on GET /analytics/dashboard.
// ─────────────────────────────────────────────────────────────────────────
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('catalogue_link_views', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },
            brandId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            catalogueId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'catalogues', key: 'id' },
                onDelete: 'CASCADE',
            },
            customerId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'customers', key: 'id' },
                onDelete: 'CASCADE',
            },
            createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
        });

        await queryInterface.addIndex('catalogue_link_views', ['brandId', 'catalogueId']);
        await queryInterface.addIndex('catalogue_link_views', ['catalogueId', 'customerId']);
        await queryInterface.addIndex('catalogue_link_views', ['brandId', 'createdAt']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('catalogue_link_views');
    },
};
