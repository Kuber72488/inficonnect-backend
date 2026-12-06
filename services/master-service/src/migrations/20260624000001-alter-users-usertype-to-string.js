export const up = async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.query(
        `ALTER TABLE "users" ALTER COLUMN "userType" TYPE VARCHAR(50);`
    );

    await queryInterface.changeColumn('users', 'userType', {
        type: Sequelize.STRING(50),
        allowNull: false,
        defaultValue: 'staff',
    });

    await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS "enum_users_userType";`
    );
};

export const down = async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.query(
        `CREATE TYPE "enum_users_userType" AS ENUM ('ens', 'super_admin', 'admin', 'staff');`
    );
    await queryInterface.sequelize.query(
        `ALTER TABLE "users" ALTER COLUMN "userType" TYPE "enum_users_userType" USING "userType"::"enum_users_userType";`
    );
    await queryInterface.changeColumn('users', 'userType', {
        type: Sequelize.ENUM('ens', 'super_admin', 'admin', 'staff'),
        allowNull: false,
        defaultValue: 'staff',
    });
};