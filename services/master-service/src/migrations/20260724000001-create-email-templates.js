'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('email_templates', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
            brandId: { type: Sequelize.INTEGER, allowNull: false },
            name: { type: Sequelize.STRING(150), allowNull: false },
            subject: { type: Sequelize.STRING(255), allowNull: false },
            html: { type: Sequelize.TEXT, allowNull: false },
            type: { type: Sequelize.STRING(50), allowNull: false, defaultValue: 'general' },
            status: { type: Sequelize.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('email_templates', ['brandId', 'name'], { unique: true, name: 'email_templates_brand_name_unique' });
        await queryInterface.addIndex('email_templates', ['brandId', 'type']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('email_templates');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_email_templates_status";');
    },
};