'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      // Check if column already exists
      const table = await queryInterface.describeTable('order_status_histories', { transaction });
      if (!table.brandId) {
        // Add brandId column by copying from orders table
        await queryInterface.addColumn('order_status_histories', 'brandId', {
          type: Sequelize.INTEGER,
          allowNull: true,
          defaultValue: null,
        }, { transaction });

        // Populate brandId from orders table
        await queryInterface.sequelize.query(
          `UPDATE order_status_histories
           SET "brandId" = (SELECT "brandId" FROM orders WHERE orders.id = order_status_histories."orderId")`,
          { transaction }
        );

        // Make column NOT NULL
        await queryInterface.changeColumn('order_status_histories', 'brandId', {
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
      const table = await queryInterface.describeTable('order_status_histories', { transaction });
      if (table.brandId) {
        await queryInterface.removeColumn('order_status_histories', 'brandId', { transaction });
      }
      await transaction.commit();
    } catch (err) {
      await transaction.rollback();
      throw err;
    }
  }
};
