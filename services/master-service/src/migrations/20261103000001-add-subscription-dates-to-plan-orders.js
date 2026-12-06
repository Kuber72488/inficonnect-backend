'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('plan_orders', 'activatedAt', {
            type: Sequelize.DATE,
            allowNull: true,
            comment: 'When the plan was activated',
        });

        await queryInterface.addColumn('plan_orders', 'expiresAt', {
            type: Sequelize.DATE,
            allowNull: true,
            comment: 'Expiry date for monthly plans (30 days after activation)',
        });

        await queryInterface.addColumn('plan_orders', 'deactivatedAt', {
            type: Sequelize.DATE,
            allowNull: true,
            comment: 'When the plan was deactivated/cancelled',
        });
    },

    down: async (queryInterface) => {
        await queryInterface.removeColumn('plan_orders', 'activatedAt');
        await queryInterface.removeColumn('plan_orders', 'expiresAt');
        await queryInterface.removeColumn('plan_orders', 'deactivatedAt');
    }
};
