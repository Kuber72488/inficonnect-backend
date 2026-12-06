'use strict';

// ─────────────────────────────────────────────────────────────────────
// Order lifecycle status (INITIATED/CONFIRMED/SHIPPED/DELIVERED/CANCELLED)
// — separate from the existing Shopify-style "financial_status" /
// "fulfillment_status" fields, which stay untouched. New orders default to
// INITIATED; existing orders backfill to INITIATED too (they're all
// freshly-placed buy_now/checkout orders at the time of this migration).
//
// "catalogueId" links an order back to the shared-catalogue-link it was
// placed from (buyNow already resolves this via the customer's token, it
// just never persisted it on the order) — needed so GET order APIs can
// return catalogue details without inventing a new relationship.
// ─────────────────────────────────────────────────────────────────────

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('orders', 'status', {
            type: Sequelize.STRING(20),
            allowNull: false,
            defaultValue: 'INITIATED',
        });

        await queryInterface.addColumn('orders', 'catalogueId', {
            type: Sequelize.INTEGER,
            allowNull: true,
        });

        await queryInterface.addIndex('orders', ['brandId', 'status']);
    },

    async down(queryInterface) {
        await queryInterface.removeIndex('orders', ['brandId', 'status']).catch(() => { });
        await queryInterface.removeColumn('orders', 'status');
        await queryInterface.removeColumn('orders', 'catalogueId');
    },
};
