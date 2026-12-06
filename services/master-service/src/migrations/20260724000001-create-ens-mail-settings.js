'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('ens_mail_settings', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
            ensId: { type: Sequelize.INTEGER, allowNull: false, unique: true },

            // SMTP / Mail Provider
            host: { type: Sequelize.STRING, allowNull: true },
            port: { type: Sequelize.INTEGER, allowNull: true, defaultValue: 587 },
            username: { type: Sequelize.STRING, allowNull: true },
            password: { type: Sequelize.STRING, allowNull: true },
            fromEmail: { type: Sequelize.STRING, allowNull: true },
            fromName: { type: Sequelize.STRING, allowNull: true },
            secure: { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false },
            service: { type: Sequelize.STRING, allowNull: true, defaultValue: 'gmail' },
            enabled: { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: true },
            autoSend: { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: true },

            // Meta
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('ens_mail_settings');
    }
};