'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('catalogues', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
                allowNull: false,
            },
            name: {
                type: Sequelize.STRING(200),
                allowNull: false,
            },
            customerId: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },
            staffId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            brandId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            shareToken: {
                type: Sequelize.UUID,
                allowNull: true,
                unique: true,
            },
            sharedAt: {
                type: Sequelize.DATE,
                allowNull: true,
            },
            isActive: {
                type: Sequelize.BOOLEAN,
                defaultValue: true,
            },
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('catalogues', ['customerId']);
        await queryInterface.addIndex('catalogues', ['staffId']);
        await queryInterface.addIndex('catalogues', ['brandId']);
        await queryInterface.addIndex('catalogues', ['shareToken']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('catalogues');
    },
};