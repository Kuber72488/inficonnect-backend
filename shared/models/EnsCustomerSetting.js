import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// ── Customer Setting ─────────────────────────────────────────────────────
// Controls whether full customer details are visible or hidden
// for a specific user type across portals / microsites / public APIs.

const EnsCustomerSetting = sequelize.define('EnsCustomerSetting', {

    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },

    userType: {
        type: DataTypes.STRING,
        allowNull: false,
    },

    // Toggle: true = Show Full Customer Details
    //         false = Hide Full Customer Details
    fullCustomerDetails: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
    },

    createdBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

    updatedBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
    },

}, {
    tableName: 'ens_customer_settings',
    timestamps: true,
    indexes: [
        { unique: true, fields: ['userType'] },
    ],
});

export default EnsCustomerSetting;
