'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('attribute_categories', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
            brandId: { type: Sequelize.INTEGER, allowNull: false },
            industry: { type: Sequelize.ENUM('jewellery', 'clothing'), allowNull: false },
            name: { type: Sequelize.STRING(100), allowNull: false },
            code: { type: Sequelize.STRING(100), allowNull: false },
            parentId: { type: Sequelize.INTEGER, allowNull: true },
            icon: { type: Sequelize.STRING(50), allowNull: true },
            displayOrder: { type: Sequelize.INTEGER, defaultValue: 0 },
            isActive: { type: Sequelize.BOOLEAN, defaultValue: true },
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('attribute_categories', ['brandId', 'code'], { unique: true, name: 'attribute_categories_brand_code_unique' });
        await queryInterface.addIndex('attribute_categories', ['brandId', 'industry']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('attribute_categories');
        await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_attribute_categories_industry";');
    },
};