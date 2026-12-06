'use strict';
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('catalogues', 'pdfUrl', {
            type: Sequelize.STRING(500),
            allowNull: true,
            defaultValue: null,
        });
    },

    async down(queryInterface, Sequelize) {
        await queryInterface.removeColumn('catalogues', 'pdfUrl');
    },
};