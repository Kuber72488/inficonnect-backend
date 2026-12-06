'use strict';

// ─────────────────────────────────────────────────────────────────────
// OrderStatusHistory — insert-only audit log. One row per status change
// (never per order creation — an order's very first status is just its
// "status" column default, no history row for that). Powers the
// statusHistory list shown in GET all-orders / GET order-by-id.
// ─────────────────────────────────────────────────────────────────────

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('order_status_histories', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },
            orderId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'orders', key: 'id' },
                onDelete: 'CASCADE',
            },
            previousStatus: {
                type: Sequelize.STRING(20),
                allowNull: true,
            },
            newStatus: {
                type: Sequelize.STRING(20),
                allowNull: false,
            },
            changedBy: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },
            createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
        });

        await queryInterface.addIndex('order_status_histories', ['orderId', 'createdAt']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('order_status_histories');
    },
};
