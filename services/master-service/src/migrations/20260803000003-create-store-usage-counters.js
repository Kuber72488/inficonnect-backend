'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('store_usage_counters', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },

            brandId: { type: Sequelize.INTEGER, allowNull: false },
            storeId: { type: Sequelize.INTEGER, allowNull: false },

            hitCount: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
            lastHitAt: { type: Sequelize.DATE, allowNull: true },

            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('store_usage_counters', ['brandId', 'storeId'], { unique: true });
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('store_usage_counters');
    }
};