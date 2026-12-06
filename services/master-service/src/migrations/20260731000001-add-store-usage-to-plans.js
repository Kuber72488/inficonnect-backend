'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('plans', 'store', {
            type: Sequelize.INTEGER,
            allowNull: true,
        });
        await queryInterface.addColumn('plans', 'usage', {
            type: Sequelize.INTEGER,
            allowNull: true,
        });
    },

    down: async (queryInterface) => {
        await queryInterface.removeColumn('plans', 'store');
        await queryInterface.removeColumn('plans', 'usage');
    }
};