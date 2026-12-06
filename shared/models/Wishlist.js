import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Wishlist = sequelize.define('Wishlist', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    customerId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    catalogueId: {
            type: DataTypes.INTEGER,
            allowNull: false,
    },
}, {
    tableName: 'wishlists',
    timestamps: true,
    indexes: [
        {
            unique: true,
            fields: ['customerId', 'brandId', 'catalogueId'],
        },
    ],
});

export default Wishlist;