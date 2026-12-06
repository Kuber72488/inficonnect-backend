'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('appointments', 'endTime', {
            type: Sequelize.TIME,
            allowNull: true,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeColumn('appointments', 'endTime');
    },
};