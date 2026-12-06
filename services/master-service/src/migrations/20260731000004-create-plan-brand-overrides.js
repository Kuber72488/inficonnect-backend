'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('plan_brand_overrides', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },

            planId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            brandId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },

            name: { type: Sequelize.STRING, allowNull: true },
            price: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
            currency: { type: Sequelize.STRING(10), allowNull: true },
            billingCycle: {
                type: Sequelize.ENUM('monthly', 'quarterly', 'yearly', 'one_time'),
                allowNull: true,
            },
            features: { type: Sequelize.JSONB, allowNull: true },
            store: { type: Sequelize.INTEGER, allowNull: true },
            usage: { type: Sequelize.INTEGER, allowNull: true },
            recommended: { type: Sequelize.BOOLEAN, allowNull: true },
            status: {
                type: Sequelize.ENUM('active', 'inactive', 'archived'),
                allowNull: true,
            },

            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('plan_brand_overrides', ['planId', 'brandId'], { unique: true });
        await queryInterface.addIndex('plan_brand_overrides', ['brandId']);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('plan_brand_overrides');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plan_brand_overrides_billingCycle";');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plan_brand_overrides_status";');
    }
};