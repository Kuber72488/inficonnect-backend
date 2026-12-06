'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('appearance_themes', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },

            themeId: { type: Sequelize.STRING, allowNull: false },
            brandId: { type: Sequelize.INTEGER, allowNull: false, unique: true },
            parentId: { type: Sequelize.INTEGER, allowNull: true },

            identity: { type: Sequelize.JSONB, allowNull: true, defaultValue: {} },
            colors: { type: Sequelize.JSONB, allowNull: true, defaultValue: {} },
            typography: { type: Sequelize.JSONB, allowNull: true, defaultValue: {} },
            shape: { type: Sequelize.JSONB, allowNull: true, defaultValue: {} },
            copy: { type: Sequelize.JSONB, allowNull: true, defaultValue: {} },
            contact: { type: Sequelize.JSONB, allowNull: true, defaultValue: {} },
            features: { type: Sequelize.JSONB, allowNull: true, defaultValue: {} },

            isActive: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },

            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('appearance_themes', ['brandId']);
        await queryInterface.addIndex('appearance_themes', ['parentId']);
        await queryInterface.addIndex('appearance_themes', ['themeId']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('appearance_themes');
    },
};