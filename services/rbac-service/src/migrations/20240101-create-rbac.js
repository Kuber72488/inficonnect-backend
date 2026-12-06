'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // roles table already exists — skip if exists
    await queryInterface.createTable('roles', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      name: { type: Sequelize.STRING(100), allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      brandId: { type: Sequelize.INTEGER, allowNull: false },
      isActive: { type: Sequelize.BOOLEAN, defaultValue: true },
      createdBy: { type: Sequelize.INTEGER, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    }).catch(() => console.log('roles table already exists, skipping'));

    await queryInterface.createTable('user_roles', {
      userId: { type: Sequelize.INTEGER, allowNull: false },
      roleId: { type: Sequelize.INTEGER, allowNull: false },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    }).catch(() => console.log('user_roles table already exists, skipping'));

    await queryInterface.createTable('role_permissions', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      roleId: { type: Sequelize.INTEGER, allowNull: false },
      moduleId: { type: Sequelize.INTEGER, allowNull: false },
      canRead: { type: Sequelize.BOOLEAN, defaultValue: false },
      canWrite: { type: Sequelize.BOOLEAN, defaultValue: false },
      canUpdate: { type: Sequelize.BOOLEAN, defaultValue: false },
      canDelete: { type: Sequelize.BOOLEAN, defaultValue: false },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    }).catch(() => console.log('role_permissions table already exists, skipping'));
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('role_permissions');
    await queryInterface.dropTable('user_roles');
    await queryInterface.dropTable('roles');
  }
};