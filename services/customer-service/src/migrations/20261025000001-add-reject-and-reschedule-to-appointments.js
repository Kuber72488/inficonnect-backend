'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        // Postgres enum mein naya value add karna
        await queryInterface.sequelize.query(
            `ALTER TYPE "enum_appointments_status" ADD VALUE IF NOT EXISTS 'rejected'`
        );
        await queryInterface.addColumn('appointments', 'rejectionNote', {
            type: Sequelize.TEXT,
            allowNull: true,
        });
        await queryInterface.addColumn('appointments', 'rejectedAt', {
            type: Sequelize.DATE,
            allowNull: true,
        });
        await queryInterface.addColumn('appointments', 'rescheduleCount', {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0,
        });
        await queryInterface.addColumn('appointments', 'rescheduledFromId', {
            type: Sequelize.INTEGER,
            allowNull: true,
        });
    },

    async down(queryInterface) {
        // Postgres enum value remove nahi hota, isliye sirf columns hatate hain
        await queryInterface.removeColumn('appointments', 'rescheduledFromId');
        await queryInterface.removeColumn('appointments', 'rescheduleCount');
        await queryInterface.removeColumn('appointments', 'rejectedAt');
        await queryInterface.removeColumn('appointments', 'rejectionNote');
    },
};
