import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// Ek customer ka ek hi active cart hota hai (get-or-create pattern se
// service layer mein handle hota hai) — checkout ke baad items clear ho
// jaate hain, cart row wahi reuse hoti hai.
const Cart = sequelize.define('Cart', {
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
    tableName: 'carts',
    timestamps: true,
    indexes: [
        {
            unique: true,
            fields: ['customerId', 'brandId','catalogueId'],
        },
    ],
});

export default Cart;