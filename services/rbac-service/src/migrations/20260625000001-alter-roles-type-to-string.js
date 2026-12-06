'use strict';

// ⚠️ Previously 'type' column was a Postgres ENUM (super_admin, admin, staff).
// Now UserType is a dynamic master table, so the column is changed to plain STRING
// to allow any new type (distributor, HR, etc.) to be stored dynamically.

module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.sequelize.query(
            `ALTER TABLE "roles" ALTER COLUMN "type" TYPE VARCHAR(50);`
        );

        await queryInterface.changeColumn('roles', 'type', {
            type: Sequelize.STRING(50),
            allowNull: false,
            defaultValue: 'staff',
        });

        await queryInterface.sequelize.query(
            `DROP TYPE IF EXISTS "enum_roles_type";`
        );
    },

    down: async (queryInterface, Sequelize) => {
        await queryInterface.sequelize.query(
            `CREATE TYPE "enum_roles_type" AS ENUM ('super_admin', 'admin', 'staff');`
        );
        await queryInterface.sequelize.query(
            `ALTER TABLE "roles" ALTER COLUMN "type" TYPE "enum_roles_type" USING "type"::"enum_roles_type";`
        );
        await queryInterface.changeColumn('roles', 'type', {
            type: Sequelize.ENUM('super_admin', 'admin', 'staff'),
            allowNull: false,
            defaultValue: 'staff',
        });
    },
};