'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('attributes', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
            brandId: { type: Sequelize.INTEGER, allowNull: false },
            industry: { type: Sequelize.ENUM('jewellery', 'clothing', 'both'), allowNull: false, defaultValue: 'both' },
            name: { type: Sequelize.STRING(100), allowNull: false },
            code: { type: Sequelize.STRING(100), allowNull: false },
            inputType: { type: Sequelize.ENUM('dropdown', 'multiselect', 'text', 'number', 'boolean'), allowNull: false, defaultValue: 'dropdown' },
            unit: { type: Sequelize.STRING(20), allowNull: true },
            isRequired: { type: Sequelize.BOOLEAN, defaultValue: false },
            displayOrder: { type: Sequelize.INTEGER, defaultValue: 0 },
            isActive: { type: Sequelize.BOOLEAN, defaultValue: true },
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('attributes', ['brandId', 'code'], { unique: true, name: 'attributes_brand_code_unique' });
        await queryInterface.addIndex('attributes', ['brandId', 'industry']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('attributes');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_attributes_industry";');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_attributes_inputType";');
    },
};