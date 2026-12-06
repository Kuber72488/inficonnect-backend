'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('wishlist_items', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
                allowNull: false,
            },
            wishlistId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'wishlists', key: 'id' },
                onDelete: 'CASCADE',
            },
            variantId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'product_variants', key: 'id' },
                onDelete: 'CASCADE',
            },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('wishlist_items', ['wishlistId', 'variantId'], { unique: true });
    },

    async down(queryInterface) {
        await queryInterface.dropTable('wishlist_items');
    },
};