'use strict';

// ─────────────────────────────────────────────────────────────────────
// "Buy Now with COD" flow ke liye orders table pe naye fields:
//   - payment_method : 'cod' | 'prepaid' (default 'prepaid', purane orders ke liye)
//   - order_type     : 'checkout' (cart se) | 'buy_now' (direct single-product)
//   - storeId        : kaunsa store ye order fulfill karega (saaman wahi se jayega)
//   - staffId        : store ka staff jo customer se assign hai (catalogue.staffId)
// ─────────────────────────────────────────────────────────────────────

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('orders', 'payment_method', {
            type: Sequelize.STRING(20),
            allowNull: true,
            defaultValue: 'prepaid',
        });

        await queryInterface.addColumn('orders', 'order_type', {
            type: Sequelize.STRING(20),
            allowNull: true,
            defaultValue: 'checkout',
        });

        await queryInterface.addColumn('orders', 'storeId', {
            type: Sequelize.INTEGER,
            allowNull: true,
        });

        await queryInterface.addColumn('orders', 'staffId', {
            type: Sequelize.INTEGER,
            allowNull: true,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeColumn('orders', 'payment_method');
        await queryInterface.removeColumn('orders', 'order_type');
        await queryInterface.removeColumn('orders', 'storeId');
        await queryInterface.removeColumn('orders', 'staffId');
    },
};