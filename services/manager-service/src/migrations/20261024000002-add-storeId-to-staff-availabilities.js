'use strict';
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('StaffAvailabilities', 'storeId', {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0,  // Temporary default for existing rows
            comment: 'Store ID for store-level scoping (replaces brand-level scoping)',
        });

        // Add index for faster queries (critical for availableSlots API)
        await queryInterface.addIndex('StaffAvailabilities', ['storeId']);
        await queryInterface.addIndex('StaffAvailabilities', ['storeId', 'specificDate']);
    },

    async down(queryInterface, Sequelize) {
        await queryInterface.removeIndex('StaffAvailabilities', ['storeId', 'specificDate']);
        await queryInterface.removeIndex('StaffAvailabilities', ['storeId']);
        await queryInterface.removeColumn('StaffAvailabilities', 'storeId');
    },
};
