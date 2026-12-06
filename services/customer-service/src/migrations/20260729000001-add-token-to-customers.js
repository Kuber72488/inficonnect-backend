'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('customers', 'token', {
            type: Sequelize.STRING(64),
            allowNull: true,
            unique: true,
        });

        // ✅ Existing customers ke liye bhi token backfill karo (Postgres ka
        // gen_random_uuid() — pgcrypto extension zaroor honi chahiye, jo
        // ensure kar rahe hain neeche).
        await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
        await queryInterface.sequelize.query(
            'UPDATE customers SET token = gen_random_uuid()::text WHERE token IS NULL;'
        );
    },

    async down(queryInterface) {
        await queryInterface.removeColumn('customers', 'token');
    },
};