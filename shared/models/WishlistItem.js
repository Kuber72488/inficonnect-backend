import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const WishlistItem = sequelize.define('WishlistItem', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    wishlistId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    variantId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    catalogueId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
}, {
    tableName: 'wishlist_items',
    timestamps: true,
    indexes: [
        {
            unique: true,
            fields: ['wishlistId', 'variantId', 'catalogueId'],
        },
    ],
});

export default WishlistItem;