'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('contact_forms', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },

            // Form Fields
            name: {
                type: Sequelize.STRING(100),
                allowNull: false,
            },
            email: {
                type: Sequelize.STRING(150),
                allowNull: false,
            },
            contactNumber: {
                type: Sequelize.STRING(20),
                allowNull: false,
            },
            companyName: {
                type: Sequelize.STRING(200),
                allowNull: false,
            },
            notes: {
                type: Sequelize.STRING(200),
                allowNull: false,
            },

            // Brand linkage (if logged-in user submits)
            brandId: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },
            parentId: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },

            // Status
            isActive: {
                type: Sequelize.BOOLEAN,
                defaultValue: true,
            },

            // Meta
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        // Email index — for quick lookups
        await queryInterface.addIndex('contact_forms', ['email']);
        await queryInterface.addIndex('contact_forms', ['brandId']);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('contact_forms');
    },
};