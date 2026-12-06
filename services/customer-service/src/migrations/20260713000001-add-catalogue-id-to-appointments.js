'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('appointments', 'catalogueId', {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'catalogues', key: 'id' },
            onDelete: 'SET NULL',
        });

        await queryInterface.addIndex('appointments', ['catalogueId']);
    },

    async down(queryInterface) {
        await queryInterface.removeIndex('appointments', ['catalogueId']);
        await queryInterface.removeColumn('appointments', 'catalogueId');
    },
};