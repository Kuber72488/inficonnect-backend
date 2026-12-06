'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('user_types', 'hierarchy', {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 100,
        }).catch(() => console.log('hierarchy column already exists, skipping'));

        await queryInterface.bulkUpdate('user_types', { hierarchy: 0 }, { name: 'ens' });
        await queryInterface.bulkUpdate('user_types', { hierarchy: 1 }, { name: 'super_admin' });
        await queryInterface.bulkUpdate('user_types', { hierarchy: 2 }, { name: 'admin' });
        await queryInterface.bulkUpdate('user_types', { hierarchy: 3 }, { name: 'staff' });
    },

    down: async (queryInterface) => {
        await queryInterface.removeColumn('user_types', 'hierarchy');
    },
};