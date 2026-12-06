'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('microsite_hits', {
            id: {
                type: Sequelize.BIGINT,
                autoIncrement: true,
                primaryKey: true,
            },

            brandId: { type: Sequelize.INTEGER, allowNull: false },
            storeId: { type: Sequelize.INTEGER, allowNull: false },
            planUsageId: { type: Sequelize.INTEGER, allowNull: true },

            ip: { type: Sequelize.STRING, allowNull: true },
            userAgent: { type: Sequelize.STRING(512), allowNull: true },
            referrer: { type: Sequelize.STRING(512), allowNull: true },
            path: { type: Sequelize.STRING(255), allowNull: true },

            createdAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('microsite_hits', ['brandId', 'storeId']);
        await queryInterface.addIndex('microsite_hits', ['brandId', 'createdAt']);
        await queryInterface.addIndex('microsite_hits', ['storeId', 'createdAt']);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('microsite_hits');
    }
};