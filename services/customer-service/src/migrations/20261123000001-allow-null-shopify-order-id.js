'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        // 1. Make column nullable
        await queryInterface.changeColumn('orders', 'shopify_order_id', {
            type: Sequelize.STRING,
            allowNull: true,
        });

        // 2. Remove old unique constraint
        try {
            await queryInterface.removeConstraint('orders', 'orders_brandId_shopify_order_id_unique');
        } catch (e) {
            console.log('Note: Could not remove constraint');
        }

        // 3. Create PARTIAL unique index - allows NULLs but keeps Shopify orders unique
        await queryInterface.sequelize.query(`
            CREATE UNIQUE INDEX IF NOT EXISTS orders_brandId_shopify_order_id_partial
            ON orders(brandId, shopify_order_id)
            WHERE shopify_order_id IS NOT NULL;
        `);
    },

    async down(queryInterface, Sequelize) {
        // 1. Drop partial index
        try {
            await queryInterface.sequelize.query(`
                DROP INDEX IF EXISTS orders_brandId_shopify_order_id_partial;
            `);
        } catch (e) {
            console.log('Note: Could not drop partial index');
        }

        // 2. Revert column
        await queryInterface.changeColumn('orders', 'shopify_order_id', {
            type: Sequelize.STRING,
            allowNull: false,
        });

        // 3. Recreate old constraint
        try {
            await queryInterface.addConstraint('orders', {
                fields: ['brandId', 'shopify_order_id'],
                type: 'unique',
                name: 'orders_brandId_shopify_order_id_unique',
            });
        } catch (e) {
            console.log('Note: Could not recreate constraint');
        }
    },
};
