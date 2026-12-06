'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        // 1. Add brandId column (null = system-wide type like ens/super_admin)
        await queryInterface.addColumn('user_types', 'brandId', {
            type: Sequelize.INTEGER,
            allowNull: true,
        }).catch(() => console.log('brandId column already exists, skipping'));

        // 2. Drop the old GLOBAL unique constraint on `name` — this was the
        //    root cause of "dusre brand same name se type nahi bana pa raha".
        //    Postgres auto-names single-column unique constraints as
        //    "<table>_<column>_key" by default.
        await queryInterface.removeConstraint('user_types', 'user_types_name_key')
            .catch(() => console.log('user_types_name_key not found, skipping'));

        // 3. Add the new composite unique index: same name is fine across
        //    different brands, must be unique within one brand.
        await queryInterface.addIndex('user_types', ['name', 'brandId'], {
            unique: true,
            name: 'user_types_name_brand_unique',
        }).catch(() => console.log('user_types_name_brand_unique already exists, skipping'));
    },

    down: async (queryInterface) => {
        await queryInterface.removeIndex('user_types', 'user_types_name_brand_unique').catch(() => { });
        await queryInterface.addConstraint('user_types', {
            fields: ['name'],
            type: 'unique',
            name: 'user_types_name_key',
        }).catch(() => { });
        await queryInterface.removeColumn('user_types', 'brandId').catch(() => { });
    },
};