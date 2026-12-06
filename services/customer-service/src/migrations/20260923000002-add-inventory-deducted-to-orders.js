'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        const tableDefinition = await queryInterface.describeTable('orders');

        if (!tableDefinition.is_inventory_deducted) {
            await queryInterface.addColumn('orders', 'is_inventory_deducted', {
                type: Sequelize.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            });
        }
    },

    async down(queryInterface) {
        const tableDefinition = await queryInterface.describeTable('orders');

        if (tableDefinition.is_inventory_deducted) {
            await queryInterface.removeColumn('orders', 'is_inventory_deducted');
        }
    },
};
