'use strict';

module.exports = {
    async up(queryInterface) {
        // Add 'closed' status to appointments enum
        await queryInterface.sequelize.query(
            `ALTER TYPE "enum_appointments_status" ADD VALUE IF NOT EXISTS 'closed'`
        );
    },

    async down(queryInterface) {
        // Postgres enum values cannot be removed, so no action needed
    },
};
