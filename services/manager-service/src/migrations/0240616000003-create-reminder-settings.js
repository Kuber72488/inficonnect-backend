'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('reminder_settings', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
            staffId: { type: Sequelize.INTEGER, allowNull: false },
            brandId: { type: Sequelize.INTEGER, allowNull: false },
            catalogueId: { type: Sequelize.INTEGER, allowNull: true, defaultValue: null },
            unit: { type: Sequelize.ENUM('minutes', 'days'), allowNull: false, defaultValue: 'days' },
            value: { type: Sequelize.INTEGER, allowNull: false },
            isActive: { type: Sequelize.BOOLEAN, defaultValue: true },
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.createTable('reminder_logs', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
            catalogueId: { type: Sequelize.INTEGER, allowNull: false },
            customerId: { type: Sequelize.INTEGER, allowNull: false },
            staffId: { type: Sequelize.INTEGER, allowNull: false },
            sentAt: { type: Sequelize.DATE, allowNull: false },
            status: { type: Sequelize.ENUM('sent', 'failed'), defaultValue: 'sent' },
            error: { type: Sequelize.TEXT, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('reminder_settings', ['staffId', 'brandId']);
        await queryInterface.addIndex('reminder_settings', ['catalogueId']);
        await queryInterface.addIndex('reminder_logs', ['catalogueId', 'customerId']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('reminder_logs');
        await queryInterface.dropTable('reminder_settings');
    },
};