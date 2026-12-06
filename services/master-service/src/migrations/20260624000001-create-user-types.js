'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('user_types', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
            name: { type: Sequelize.STRING(50), allowNull: false, unique: true },
            label: { type: Sequelize.STRING(100), allowNull: true },
            description: { type: Sequelize.TEXT, allowNull: true },
            isSystem: { type: Sequelize.BOOLEAN, defaultValue: false },
            isActive: { type: Sequelize.BOOLEAN, defaultValue: true },
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        const now = new Date();
        await queryInterface.bulkInsert('user_types', [
            { name: 'ens', label: 'ENS', isSystem: true, isActive: true, createdAt: now, updatedAt: now },
            { name: 'super_admin', label: 'Super Admin', isSystem: true, isActive: true, createdAt: now, updatedAt: now },
            { name: 'admin', label: 'Admin', isSystem: true, isActive: true, createdAt: now, updatedAt: now },
            { name: 'staff', label: 'Staff', isSystem: true, isActive: true, createdAt: now, updatedAt: now },
        ]);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('user_types');
    },
};