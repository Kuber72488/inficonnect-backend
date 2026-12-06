'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('catalogue_products', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
                allowNull: false,
            },
            catalogueId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            productId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            variantId: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },
            note: {
                type: Sequelize.TEXT,
                allowNull: true,
            },
            sortOrder: {
                type: Sequelize.INTEGER,
                defaultValue: 0,
            },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('catalogue_products', ['catalogueId']);
        await queryInterface.addIndex('catalogue_products', ['productId']);
        await queryInterface.addConstraint('catalogue_products', {
            fields: ['catalogueId', 'productId', 'variantId'],
            type: 'unique',
            name: 'unique_catalogue_product_variant',
        });
    },

    async down(queryInterface) {
        await queryInterface.dropTable('catalogue_products');
    },
};