'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('plan_orders', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },

            // Who is paying
            brandId: { type: Sequelize.INTEGER, allowNull: false },
            parentId: { type: Sequelize.INTEGER, allowNull: true },

            // Which plan
            planId: { type: Sequelize.INTEGER, allowNull: false },
            planName: { type: Sequelize.STRING, allowNull: false },
            planSlug: { type: Sequelize.STRING, allowNull: true },

            // Razorpay Order (backend creates this)
            razorpayOrderId: {
                type: Sequelize.STRING,
                allowNull: false,
                unique: true,
            },

            // Razorpay Payment (frontend sends after paying)
            razorpayPaymentId: { type: Sequelize.STRING, allowNull: true },
            razorpaySignature: { type: Sequelize.STRING, allowNull: true },

            // Amount
            amount: { type: Sequelize.DECIMAL(10, 2), allowNull: false },
            currency: { type: Sequelize.STRING(10), defaultValue: 'INR' },

            // Status
            status: {
                type: Sequelize.ENUM('created', 'paid', 'failed', 'refunded'),
                defaultValue: 'created',
            },

            // Subscription window
            billingCycle: { type: Sequelize.STRING, allowNull: true },
            startDate: { type: Sequelize.DATE, allowNull: true },
            endDate: { type: Sequelize.DATE, allowNull: true },

            // Meta
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('plan_orders', ['brandId']);
        await queryInterface.addIndex('plan_orders', ['planId']);
        await queryInterface.addIndex('plan_orders', ['status']);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('plan_orders');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plan_orders_status";');
    }
};