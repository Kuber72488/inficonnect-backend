'use strict';
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('Appointments', 'storeId', {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0,  // Temporary default for existing rows
            comment: 'Store ID for store-level scoping (replaces brand-level scoping)',
        });

        // Add index for faster queries
        await queryInterface.addIndex('Appointments', ['storeId']);
    },

    async down(queryInterface, Sequelize) {
        await queryInterface.removeIndex('Appointments', ['storeId']);
        await queryInterface.removeColumn('Appointments', 'storeId');
    },
};
