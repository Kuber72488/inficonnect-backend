'use strict';

// Remove the DEFAULT value from the note column so that NULL stays NULL
// (instead of being replaced with "Buy now COD order")

module.exports = {
    async up(queryInterface, Sequelize) {
        // Remove DEFAULT value from note column so NULL stays NULL
        // (PostgreSQL won't use DEFAULT if NULL is explicitly inserted)
        await queryInterface.sequelize.query(
            `ALTER TABLE orders ALTER COLUMN note DROP DEFAULT;`
        );
    },

    async down(queryInterface, Sequelize) {
        // Restore DEFAULT if rolling back
        await queryInterface.sequelize.query(
            `ALTER TABLE orders ALTER COLUMN note SET DEFAULT 'Buy now COD order';`
        );
    },
};
