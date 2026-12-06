'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        // Postgres enums need ADD VALUE, can't be run inside a transaction
        // block that also does other DDL in some PG versions, so keep it
        // isolated and simple.
        await queryInterface.sequelize.query(
            `ALTER TYPE "enum_plan_usages_status" ADD VALUE IF NOT EXISTS 'cancelled';`
        );
    },

    down: async () => {
        // Postgres doesn't support removing a single enum value directly.
        // No-op on rollback — leaving 'cancelled' in the type is harmless.
    }
};