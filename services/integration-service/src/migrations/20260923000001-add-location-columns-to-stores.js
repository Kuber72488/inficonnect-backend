'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        const tableDefinition = await queryInterface.describeTable('stores');

        if (!tableDefinition.latitude) {
            await queryInterface.addColumn('stores', 'latitude', {
                type: Sequelize.DOUBLE,
                allowNull: true,
            });
        }

        if (!tableDefinition.longitude) {
            await queryInterface.addColumn('stores', 'longitude', {
                type: Sequelize.DOUBLE,
                allowNull: true,
            });
        }

        if (!tableDefinition.formattedAddress) {
            await queryInterface.addColumn('stores', 'formattedAddress', {
                type: Sequelize.TEXT,
                allowNull: true,
            });
        }

        if (!tableDefinition.placeId) {
            await queryInterface.addColumn('stores', 'placeId', {
                type: Sequelize.STRING,
                allowNull: true,
            });
        }
    },

    async down(queryInterface, Sequelize) {
        const tableDefinition = await queryInterface.describeTable('stores');

        if (tableDefinition.latitude) {
            await queryInterface.removeColumn('stores', 'latitude');
        }
        if (tableDefinition.longitude) {
            await queryInterface.removeColumn('stores', 'longitude');
        }
        if (tableDefinition.formattedAddress) {
            await queryInterface.removeColumn('stores', 'formattedAddress');
        }
        if (tableDefinition.placeId) {
            await queryInterface.removeColumn('stores', 'placeId');
        }
    },
};
