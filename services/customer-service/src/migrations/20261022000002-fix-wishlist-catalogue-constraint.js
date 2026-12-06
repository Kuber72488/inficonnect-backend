'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
    async up(queryInterface, Sequelize) {
        // Step 1: Drop the old wishlists_catalogue_unique index
        try {
            await queryInterface.sequelize.query('DROP INDEX IF EXISTS wishlists_catalogue_unique');
            console.log('wishlists_catalogue_unique index dropped');
        } catch (e) {
            console.log('wishlists_catalogue_unique index not found');
        }

        // Step 2: Remove old constraint FIRST (customerId, brandId only)
        try {
            await queryInterface.removeConstraint('wishlists', 'wishlists_customerId_brandId_key');
            console.log('Old constraint removed');
        } catch (e) {
            // Constraint might not exist, that's ok
            console.log('Old constraint not found, proceeding...');
        }

        // Step 3: Add catalogueId column if it doesn't exist
        try {
            await queryInterface.addColumn('wishlists', 'catalogueId', {
                type: Sequelize.INTEGER,
                allowNull: true,
            });
            console.log('catalogueId column added');
        } catch (e) {
            // Column might already exist
            console.log('catalogueId column already exists, proceeding...');
        }

        // Step 4: Backfill catalogueId with default value 1
        await queryInterface.sequelize.query(
            `UPDATE wishlists SET "catalogueId" = 1 WHERE "catalogueId" IS NULL`
        );

        // Step 5: Make catalogueId NOT NULL using raw SQL
        await queryInterface.sequelize.query(
            `ALTER TABLE wishlists ALTER COLUMN "catalogueId" SET NOT NULL`
        );

        // Step 6: Create new unique constraint with catalogueId
        await queryInterface.addConstraint('wishlists', {
            fields: ['customerId', 'brandId', 'catalogueId'],
            type: 'unique',
            name: 'wishlists_customerId_brandId_catalogueId_key'
        });
    },

    async down(queryInterface, Sequelize) {
        // Step 1: Remove new constraint
        try {
            await queryInterface.removeConstraint('wishlists', 'wishlists_customerId_brandId_catalogueId_key');
        } catch (e) {
            console.log('Constraint not found during rollback');
        }

        // Step 2: Make catalogueId nullable again using raw SQL
        try {
            await queryInterface.sequelize.query(
                `ALTER TABLE wishlists ALTER COLUMN "catalogueId" DROP NOT NULL`
            );
        } catch (e) {
            console.log('Could not drop NOT NULL constraint');
        }

        // Step 3: Restore old constraint
        try {
            await queryInterface.addConstraint('wishlists', {
                fields: ['customerId', 'brandId'],
                type: 'unique',
                name: 'wishlists_customerId_brandId_key'
            });
        } catch (e) {
            console.log('Could not restore old constraint');
        }

        // Step 4: Remove catalogueId column
        try {
            await queryInterface.removeColumn('wishlists', 'catalogueId');
        } catch (e) {
            console.log('catalogueId column removal failed');
        }

        // Step 5: Recreate the wishlists_catalogue_unique index on catalogueId
        try {
            await queryInterface.sequelize.query('CREATE UNIQUE INDEX wishlists_catalogue_unique ON wishlists USING btree ("catalogueId")');
        } catch (e) {
            console.log('Could not recreate wishlists_catalogue_unique index');
        }
    }
};
