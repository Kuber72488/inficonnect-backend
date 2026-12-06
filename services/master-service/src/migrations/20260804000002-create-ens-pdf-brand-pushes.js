'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.createTable('ens_pdf_brand_pushes', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },

            ensPdfId: { type: Sequelize.INTEGER, allowNull: false },
            brandId: { type: Sequelize.INTEGER, allowNull: false },

            fileUrl: { type: Sequelize.STRING, allowNull: true },
            title: { type: Sequelize.STRING, allowNull: true },

            pushedAt: { type: Sequelize.DATE, allowNull: true },
            pushedBy: { type: Sequelize.INTEGER, allowNull: true },

            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('ens_pdf_brand_pushes', ['ensPdfId', 'brandId'], { unique: true });
        await queryInterface.addIndex('ens_pdf_brand_pushes', ['brandId']);
    },

    down: async (queryInterface) => {
        await queryInterface.dropTable('ens_pdf_brand_pushes');
    },
};