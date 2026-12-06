'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('contact_forms', 'contacted', {
            type: Sequelize.BOOLEAN,
            defaultValue: false,
            allowNull: false,
        });
        await queryInterface.addColumn('contact_forms', 'internalNotes', {
            type: Sequelize.TEXT,
            allowNull: true,
        });
    },

    down: async (queryInterface) => {
        await queryInterface.removeColumn('contact_forms', 'contacted');
        await queryInterface.removeColumn('contact_forms', 'internalNotes');
    },
};