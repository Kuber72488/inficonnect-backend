'use strict';

module.exports = {
    up: async (queryInterface, Sequelize) => {
        // ⚠️ allowNull: true rakha hai DB level pe — kyunki existing users ke paas
        // phone nahi hoga, aur NOT NULL column add karne se migration existing
        // data pe fail ho jaati. "Required" enforcement app layer pe already hai
        // (auth.controller.js -> register), sirf naye registrations ke liye.
        await queryInterface.addColumn('users', 'phone', {
            type: Sequelize.STRING(20),
            allowNull: true,
        }).catch(() => console.log('phone column already exists, skipping'));

        // ✅ Unique index alag se — Postgres mein multiple NULLs unique constraint
        // violate nahi karte, isliye existing rows (phone = null) safe rahenge.
        await queryInterface.addIndex('users', ['phone'], {
            unique: true,
            name: 'users_phone_unique',
        }).catch(() => console.log('users_phone_unique index already exists, skipping'));
    },

    down: async (queryInterface) => {
        await queryInterface.removeIndex('users', 'users_phone_unique').catch(() => { });
        await queryInterface.removeColumn('users', 'phone');
    },
};