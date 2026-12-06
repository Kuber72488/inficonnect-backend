'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      // Check if column already exists
      const table = await queryInterface.describeTable('store_products', { transaction });
      if (!table.brandId) {
        // Add brandId column by copying from stores table
        await queryInterface.addColumn('store_products', 'brandId', {
          type: Sequelize.INTEGER,
          allowNull: true,
          defaultValue: null,
        }, { transaction });

        // Populate brandId from stores table
        await queryInterface.sequelize.query(
          `UPDATE store_products
           SET "brandId" = (SELECT "brandId" FROM stores WHERE stores.id = store_products."storeId")`,
          { transaction }
        );

        // Make column NOT NULL
        await queryInterface.changeColumn('store_products', 'brandId', {
          type: Sequelize.INTEGER,
          allowNull: false,
        }, { transaction });
      }

      await transaction.commit();
    } catch (err) {
      await transaction.rollback();
      throw err;
    }
  },

  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const table = await queryInterface.describeTable('store_products', { transaction });
      if (table.brandId) {
        await queryInterface.removeColumn('store_products', 'brandId', { transaction });
      }
      await transaction.commit();
    } catch (err) {
      await transaction.rollback();
      throw err;
    }
  }
};
