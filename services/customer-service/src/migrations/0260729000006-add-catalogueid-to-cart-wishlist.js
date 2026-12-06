'use strict';
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('carts', 'catalogueId', { type: Sequelize.INTEGER, allowNull: true });
        await queryInterface.addColumn('wishlists', 'catalogueId', { type: Sequelize.INTEGER, allowNull: true });
        await queryInterface.addIndex('carts', ['catalogueId'], { unique: true, name: 'carts_catalogue_unique' });
        await queryInterface.addIndex('wishlists', ['catalogueId'], { unique: true, name: 'wishlists_catalogue_unique' });
    },
    async down(queryInterface) {
        await queryInterface.removeColumn('carts', 'catalogueId');
        await queryInterface.removeColumn('wishlists', 'catalogueId');
    },
};