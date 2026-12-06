'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('appointments', 'suggestedDate', {
            type: Sequelize.DATEONLY,
            allowNull: true,
        });
        await queryInterface.addColumn('appointments', 'suggestedTime', {
            type: Sequelize.TIME,
            allowNull: true,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeColumn('appointments', 'suggestedTime');
        await queryInterface.removeColumn('appointments', 'suggestedDate');
    },
};
