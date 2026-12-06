'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('staff_availabilities', {
            id: {
                type: Sequelize.INTEGER,
                autoIncrement: true,
                primaryKey: true,
                allowNull: false,
            },
            staffId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: 'users', key: 'id' },
                onDelete: 'CASCADE',
            },
            brandId: {
                type: Sequelize.INTEGER,
                allowNull: false,
            },
            dayOfWeek: {
                type: Sequelize.INTEGER,
                allowNull: true,
            },
            specificDate: {
                type: Sequelize.DATEONLY,
                allowNull: true,
            },
            startTime: {
                type: Sequelize.TIME,
                allowNull: false,
            },
            endTime: {
                type: Sequelize.TIME,
                allowNull: false,
            },
            isAvailable: {
                type: Sequelize.BOOLEAN,
                defaultValue: true,
            },
            createdBy: { type: Sequelize.INTEGER, allowNull: true },
            updatedBy: { type: Sequelize.INTEGER, allowNull: true },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
        });

        await queryInterface.addIndex('staff_availabilities', ['staffId', 'brandId']);
        await queryInterface.addIndex('staff_availabilities', ['staffId', 'dayOfWeek']);
        await queryInterface.addIndex('staff_availabilities', ['staffId', 'specificDate']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('staff_availabilities');
    },
};