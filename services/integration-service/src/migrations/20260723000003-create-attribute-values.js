'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('attribute_values', {
            id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
            attributeId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'attributes', key: 'id' },
                onDelete: 'CASCADE',
            },
            brandId: { type: Sequelize.INTEGER, allowNull: false },
            value: { type: Sequelize.STRING(150), allowNull: false },
            displayOrder: { type: Sequelize.INTEGER, defaultValue: 0 },
            isActive: { type: Sequelize.BOOLEAN, defaultValue: true },
            isCustom: { type: Sequelize.BOOLEAN, defaultValue: false },
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('attribute_values', ['attributeId']);
        await queryInterface.addIndex('attribute_values', ['brandId']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('attribute_values');
    },
};