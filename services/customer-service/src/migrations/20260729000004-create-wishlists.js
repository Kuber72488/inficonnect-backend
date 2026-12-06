'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('wishlists', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
                allowNull: false,
            },
            customerId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'customers', key: 'id' },
                onDelete: 'CASCADE',
            },
            brandId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('wishlists', ['customerId', 'brandId'], { unique: true });
    },

    async down(queryInterface) {
        await queryInterface.dropTable('wishlists');
    },
};