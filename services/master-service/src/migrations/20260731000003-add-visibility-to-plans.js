'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('plans', 'targetBrandId', {
            type: Sequelize.INTEGER,
            allowNull: true,
        });
        await queryInterface.addColumn('plans', 'visibility', {
            type: Sequelize.ENUM('public', 'private'),
            allowNull: false,
            defaultValue: 'public',
        });
        await queryInterface.addIndex('plans', ['targetBrandId']);
    },

    down: async (queryInterface) => {
        await queryInterface.removeIndex('plans', ['targetBrandId']);
        await queryInterface.removeColumn('plans', 'targetBrandId');
        await queryInterface.removeColumn('plans', 'visibility');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plans_visibility";');
    }
};