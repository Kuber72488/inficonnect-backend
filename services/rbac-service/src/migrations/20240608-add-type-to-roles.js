'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('roles', 'type', {
            type: Sequelize.ENUM('super_admin', 'admin', 'staff'),
            allowNull: false,
            defaultValue: 'staff',
        });
    },

    down: async (queryInterface) => {
        await queryInterface.removeColumn('roles', 'type');
    }
};