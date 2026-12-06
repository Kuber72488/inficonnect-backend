import { sequelize } from "./shared/models/index.js";

const truncateAll = async () => {
    const tables = await sequelize.getQueryInterface().showAllTables();

    // Sab tables ek query me CASCADE ke saath truncate karo
    const tableNames = tables.map(t => `"${t}"`).join(', ');
    await sequelize.query(`TRUNCATE TABLE ${tableNames} RESTART IDENTITY CASCADE`);

    console.log('All tables truncated');
    process.exit(0);
};

truncateAll();