'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('staff_availabilities', 'slotDuration', {
            type: Sequelize.INTEGER,
            allowNull: true,
            defaultValue: 30,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeColumn('staff_availabilities', 'slotDuration');
    },
};