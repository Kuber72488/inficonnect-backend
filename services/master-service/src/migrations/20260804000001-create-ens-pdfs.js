'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('ens_pdfs', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },

            ensId: { type: Sequelize.INTEGER, allowNull: false },

            title: { type: Sequelize.STRING, allowNull: false },
            content: { type: Sequelize.TEXT, allowNull: true },

            backgroundColor: { type: Sequelize.STRING(20), allowNull: false, defaultValue: '#FFFFFF' },
            textColor: { type: Sequelize.STRING(20), allowNull: false, defaultValue: '#000000' },
            textSize: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 12 },

            fileUrl: { type: Sequelize.STRING, allowNull: true },

            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('ens_pdfs', ['ensId']);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('ens_pdfs');
    },
};