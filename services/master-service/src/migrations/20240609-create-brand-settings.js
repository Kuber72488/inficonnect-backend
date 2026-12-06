'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('brand_settings', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
            brandId: { type: Sequelize.INTEGER, allowNull: false, unique: true },

            // Brand Details
            brandName: { type: Sequelize.STRING, allowNull: true },
            parentId: { type: Sequelize.INTEGER, allowNull: true },
            siteLogoUrl: { type: Sequelize.STRING, allowNull: true },

            // Site Identity
            siteTitle: { type: Sequelize.STRING, allowNull: true },
            faviconUrl: { type: Sequelize.STRING, allowNull: true },
            tagline: { type: Sequelize.STRING, allowNull: true },
            siteEmail: { type: Sequelize.STRING, allowNull: true },
            additionalEmails: { type: Sequelize.ARRAY(Sequelize.STRING), defaultValue: [] },

            // Payment Gateway
            gatewayName: { type: Sequelize.STRING, allowNull: true },
            razorpayKeyId: { type: Sequelize.STRING, allowNull: true },
            razorpayKeySecret: { type: Sequelize.STRING, allowNull: true },

            // Third Party API
            thirdPartyApiUrl: { type: Sequelize.STRING, allowNull: true },
            thirdPartyApiKey: { type: Sequelize.STRING, allowNull: true },
            internalApiSecretKey: { type: Sequelize.STRING, allowNull: true },

            // Theme Colors
            sidebarBg: { type: Sequelize.STRING(20), defaultValue: '#5F3A2D' },
            sidebarText: { type: Sequelize.STRING(20), defaultValue: '#FCFCFC' },
            headerBg: { type: Sequelize.STRING(20), defaultValue: '#5F3A2D' },
            headerText: { type: Sequelize.STRING(20), defaultValue: '#FFFFFF' },
            primaryButton: { type: Sequelize.STRING(20), defaultValue: '#5F3A2D' },
            primaryHover: { type: Sequelize.STRING(20), defaultValue: '#AEDBD4' },
            secondaryButton: { type: Sequelize.STRING(20), defaultValue: '#BE4D2E' },
            secondaryHover: { type: Sequelize.STRING(20), defaultValue: '#D97414' },

            // Meta
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('brand_settings');
    }
};