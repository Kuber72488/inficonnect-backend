import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const UserType = sequelize.define('UserType', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    name: {
        type: DataTypes.STRING(50),
        allowNull: false,
        validate: { notEmpty: true },
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },
    label: {
        type: DataTypes.STRING(100),
        allowNull: true,
    },
    description: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    isSystem: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
    },
    hierarchy: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 100,
    },
    isActive: {
        type: DataTypes.BOOLEAN,
        defaultValue: true,
    },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'user_types',
    timestamps: true,
    indexes: [
        {
            // Same name is fine across different brands; must be unique
            // *within* a brand (and among the null-brandId system rows).
            unique: true,
            fields: ['name', 'brandId'],
            name: 'user_types_name_brand_unique',
        },
    ],
});

export const seedUserTypes = async () => {
    const defaults = [
        { name: 'ens', label: 'ENS', isSystem: true, hierarchy: 0, brandId: null },
        { name: 'super_admin', label: 'Super Admin', isSystem: true, hierarchy: 1, brandId: null }
    ];

    for (const type of defaults) {
        await UserType.findOrCreate({ where: { name: type.name, brandId: null }, defaults: type });
    }
};

export default UserType;