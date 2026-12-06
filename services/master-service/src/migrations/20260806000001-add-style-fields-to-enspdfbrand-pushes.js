'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('ens_pdf_brand_pushes', 'content', {
            type: Sequelize.TEXT,
            allowNull: true,
        });
        await queryInterface.addColumn('ens_pdf_brand_pushes', 'backgroundColor', {
            type: Sequelize.STRING(20),
            allowNull: true,
        });
        await queryInterface.addColumn('ens_pdf_brand_pushes', 'textColor', {
            type: Sequelize.STRING(20),
            allowNull: true,
        });
        await queryInterface.addColumn('ens_pdf_brand_pushes', 'textSize', {
            type: Sequelize.INTEGER,
            allowNull: true,
        });
    },

    down: async (queryInterface) => {
        await queryInterface.removeColumn('ens_pdf_brand_pushes', 'content');
        await queryInterface.removeColumn('ens_pdf_brand_pushes', 'backgroundColor');
        await queryInterface.removeColumn('ens_pdf_brand_pushes', 'textColor');
        await queryInterface.removeColumn('ens_pdf_brand_pushes', 'textSize');
    },
};