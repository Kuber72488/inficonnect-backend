'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('cart_items', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
                allowNull: false,
            },
            cartId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'carts', key: 'id' },
                onDelete: 'CASCADE',
            },
            variantId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'product_variants', key: 'id' },
                onDelete: 'CASCADE',
            },
            quantity: {
                type: Sequelize.INTEGER,
                allowNull: false,
                defaultValue: 1,
            },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('cart_items', ['cartId', 'variantId'], { unique: true });
    },

    async down(queryInterface) {
        await queryInterface.dropTable('cart_items');
    },
};