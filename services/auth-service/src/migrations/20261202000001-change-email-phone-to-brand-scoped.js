'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        // Remove old global unique constraints
        await queryInterface.removeIndex('users', 'users_email_unique')
            .catch(() => console.log('users_email_unique index not found, skipping'));

        await queryInterface.removeIndex('users', 'users_phone_unique')
            .catch(() => console.log('users_phone_unique index not found, skipping'));

        // Add brand-scoped composite unique indexes
        await queryInterface.addIndex('users', ['email', 'brandId'], {
            unique: true,
            name: 'users_email_brandId_unique',
        }).catch(() => console.log('users_email_brandId_unique index already exists, skipping'));

        await queryInterface.addIndex('users', ['phone', 'brandId'], {
            unique: true,
            name: 'users_phone_brandId_unique',
        }).catch(() => console.log('users_phone_brandId_unique index already exists, skipping'));
    },

    down: async (queryInterface) => {
        // Rollback: restore global unique constraints
        await queryInterface.removeIndex('users', 'users_email_brandId_unique')
            .catch(() => { });

        await queryInterface.removeIndex('users', 'users_phone_brandId_unique')
            .catch(() => { });

        // Re-add old global constraints if needed
        await queryInterface.addIndex('users', ['email'], {
            unique: true,
            name: 'users_email_unique',
        }).catch(() => { });

        await queryInterface.addIndex('users', ['phone'], {
            unique: true,
            name: 'users_phone_unique',
        }).catch(() => { });
    },
};
