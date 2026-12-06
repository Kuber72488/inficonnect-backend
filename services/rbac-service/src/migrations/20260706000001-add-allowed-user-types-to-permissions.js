'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('role_permissions', 'allowedUserTypes', {
            type: Sequelize.JSONB,
            allowNull: false,
            defaultValue: [],
        }).catch(() => console.log('allowedUserTypes column already exists, skipping'));
    },

    down: async (queryInterface) => {
        await queryInterface.removeColumn('role_permissions', 'allowedUserTypes');
    },
};