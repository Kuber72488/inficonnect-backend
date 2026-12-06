'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('plan_usages', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },

            brandId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                unique: true,
            },
            parentId: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },

            planId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            planOrderId: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },

            storeLimit: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },
            storeUsed: {
                type: Sequelize.INTEGER,
                allowNull: false,
                defaultValue: 0,
            },

            usageLimit: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },
            usageUsed: {
                type: Sequelize.INTEGER,
                allowNull: false,
                defaultValue: 0,
            },

            startDate: { type: Sequelize.DATE, allowNull: true },
            endDate: { type: Sequelize.DATE, allowNull: true },

            status: {
                type: Sequelize.ENUM('active', 'expired', 'exhausted'),
                defaultValue: 'active',
            },

            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('plan_usages', ['brandId'], { unique: true });
        await queryInterface.addIndex('plan_usages', ['planId']);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('plan_usages');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plan_usages_status";');
    }
};