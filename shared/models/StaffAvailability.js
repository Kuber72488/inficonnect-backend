import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const StaffAvailability = sequelize.define('StaffAvailability', {
    id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    staffId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    storeId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    brandId: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    // WEEKLY SCHEDULE
    dayOfWeek: {
        type: DataTypes.INTEGER,  // 0=Sunday, 1=Monday ... 6=Saturday
        allowNull: true,
        validate: { min: 0, max: 6 },
    },
    // DATE-SPECIFIC OVERRIDE
    specificDate: {
        type: DataTypes.DATEONLY,
        allowNull: true,
    },
    startTime: {
        type: DataTypes.TIME,
        allowNull: false,
    },
    endTime: {
        type: DataTypes.TIME,
        allowNull: false,
    },
    isAvailable: {
        type: DataTypes.BOOLEAN,
        defaultValue: true,   // false = off day / holiday (weekly row => PERMANENT weekly holiday)
    },
    // Har appointment slot kitne minutes ka hoga (e.g. 13 => 10:00-10:13, 10:13-10:26 ...)
    slotDuration: {
        type: DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 30,
        validate: { min: 5, max: 480 },
    },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true },
}, {
    tableName: 'staff_availabilities',
    timestamps: true,
    validate: {
        // ya to dayOfWeek hoga ya specificDate — dono nahi, koi ek nahi bhi nahi.
        // `== null` (loose) taaki jab ek field bilkul diya hi na jaye
        // (undefined) usse "dono diye hain" wala false-positive na aaye —
        // sirf explicit `null` hi treat kiya jaata tha pehle.
        eitherDayOrDate() {
            if (this.dayOfWeek == null && this.specificDate == null) {
                throw new Error('Either dayOfWeek or specificDate is required');
            }
            if (this.dayOfWeek != null && this.specificDate != null) {
                throw new Error('dayOfWeek and specificDate cannot both be set at the same time');
            }
        },
    },
});

export default StaffAvailability;