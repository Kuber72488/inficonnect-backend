'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('billing_transactions', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },

            brandId: { type: Sequelize.INTEGER, allowNull: false },

            category: {
                type: Sequelize.ENUM(
                    'plan_subscription',
                    'plan_cancellation',
                    'whatsapp_topup',
                    'rcs_usage',
                    'email_usage',
                    'shopify_sync',
                    'refund',
                    'manual',
                ),
                allowNull: false,
            },
            direction: {
                type: Sequelize.ENUM('credit', 'debit'),
                allowNull: false,
            },

            description: { type: Sequelize.STRING, allowNull: false },
            amount: { type: Sequelize.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
            currency: { type: Sequelize.STRING(10), defaultValue: 'INR' },

            status: {
                type: Sequelize.ENUM('success', 'pending', 'failed', 'cancelled'),
                defaultValue: 'success',
            },
            method: { type: Sequelize.STRING(30), allowNull: true },

            planOrderId: { type: Sequelize.INTEGER, allowNull: true },
            meta: { type: Sequelize.JSON, allowNull: true },

            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },

            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('billing_transactions', ['brandId']);
        await queryInterface.addIndex('billing_transactions', ['brandId', 'status']);
        await queryInterface.addIndex('billing_transactions', ['brandId', 'category']);
        await queryInterface.addIndex('billing_transactions', ['brandId', 'createdAt']);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('billing_transactions');
        // Clean up ENUM types (Postgres leaves them behind otherwise)
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_billing_transactions_category";');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_billing_transactions_direction";');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_billing_transactions_status";');
    }
};