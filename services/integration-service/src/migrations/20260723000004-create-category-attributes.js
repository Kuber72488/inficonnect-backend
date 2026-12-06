'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('category_attributes', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
            categoryId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'attribute_categories', key: 'id' },
                onDelete: 'CASCADE',
            },
            attributeId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'attributes', key: 'id' },
                onDelete: 'CASCADE',
            },
            isRequired: { type: Sequelize.BOOLEAN, defaultValue: false },
            displayOrder: { type: Sequelize.INTEGER, defaultValue: 0 },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('category_attributes', ['categoryId', 'attributeId'], { unique: true, name: 'category_attributes_unique' });
    },

    async down(queryInterface) {
        await queryInterface.dropTable('category_attributes');
    },
};