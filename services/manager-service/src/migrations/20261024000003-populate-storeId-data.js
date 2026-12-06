'use strict';
module.exports = {
    async up(queryInterface, Sequelize) {
        // Populate StaffAvailabilities.storeId from Catalogues table
        // Each staff member has a catalogue assigned, which has a storeId
        await queryInterface.sequelize.query(`
            UPDATE StaffAvailabilities sa
            SET storeId = (
                SELECT DISTINCT c.storeId FROM Catalogues c
                WHERE c.staffId = sa.staffId
                LIMIT 1
            )
            WHERE storeId IS NULL OR storeId = 0;
        `);

        // Populate Appointments.storeId from Catalogues table
        // Each appointment has a catalogueId, which has a storeId
        await queryInterface.sequelize.query(`
            UPDATE Appointments a
            SET storeId = (
                SELECT c.storeId FROM Catalogues c
                WHERE c.id = a.catalogueId
                LIMIT 1
            )
            WHERE storeId IS NULL OR storeId = 0;
        `);

        // Verify: Check for any remaining NULL storeId values
        const staffAvailCheckResult = await queryInterface.sequelize.query(`
            SELECT COUNT(*) as nullCount FROM StaffAvailabilities
            WHERE storeId IS NULL OR storeId = 0;
        `);

        const appointmentsCheckResult = await queryInterface.sequelize.query(`
            SELECT COUNT(*) as nullCount FROM Appointments
            WHERE storeId IS NULL OR storeId = 0;
        `);

        const staffAvailNullCount = staffAvailCheckResult[0][0]?.nullCount || 0;
        const appointmentsNullCount = appointmentsCheckResult[0][0]?.nullCount || 0;

        if (staffAvailNullCount > 0) {
            throw new Error(`StaffAvailabilities: ${staffAvailNullCount} records still have NULL/0 storeId - migration failed`);
        }

        if (appointmentsNullCount > 0) {
            throw new Error(`Appointments: ${appointmentsNullCount} records still have NULL/0 storeId - migration failed`);
        }

        console.log('✅ Data migration complete: All storeId values populated successfully');
    },

    async down(queryInterface, Sequelize) {
        // Rollback: Reset storeId to 0 for both tables
        await queryInterface.sequelize.query(`
            UPDATE StaffAvailabilities SET storeId = 0 WHERE storeId > 0;
        `);

        await queryInterface.sequelize.query(`
            UPDATE Appointments SET storeId = 0 WHERE storeId > 0;
        `);

        console.log('✅ Rollback complete: All storeId values reset to 0');
    },
};
