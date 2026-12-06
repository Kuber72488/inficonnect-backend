'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('plans', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },

            // Brand & Parent
            brandId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            parentId: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },

            // Visibility
            targetBrandId: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },
            visibility: {
                type: Sequelize.ENUM('public', 'private'),
                allowNull: false,
                defaultValue: 'public',
            },

            // Plan Identity
            name: {
                type: Sequelize.STRING,
                allowNull: false,
            },
            slug: {
                type: Sequelize.STRING,
                allowNull: false,
            },
            type: {
                type: Sequelize.STRING,
                allowNull: true,
            },

            // Pricing
            price: {
                type: Sequelize.DECIMAL(10, 2),
                allowNull: false,
                defaultValue: 0,
            },
            currency: {
                type: Sequelize.STRING(10),
                allowNull: false,
                defaultValue: 'INR',
            },
            billingCycle: {
                type: Sequelize.ENUM('monthly', 'quarterly', 'yearly', 'one_time'),
                allowNull: false,
                defaultValue: 'monthly',
            },

            // Features — unlimited JSONB array
            // Format: [{ title: "Feature name", enabled: true }, ...]
            features: {
                type: Sequelize.JSONB,
                allowNull: false,
                defaultValue: [],
            },

            // Limits
            store: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },
            usage: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },

            // Status
            recommended: {
                type: Sequelize.BOOLEAN,
                defaultValue: false,
            },
            status: {
                type: Sequelize.ENUM('active', 'inactive', 'archived'),
                defaultValue: 'active',
            },

            // Meta
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        // Indexes
        await queryInterface.addIndex('plans', ['brandId']);
        await queryInterface.addIndex('plans', ['brandId', 'slug'], { unique: true });
        await queryInterface.addIndex('plans', ['targetBrandId']);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('plans');
        // Drop ENUMs (PostgreSQL requires this)
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plans_billingCycle";');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plans_status";');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plans_visibility";');
    }
};