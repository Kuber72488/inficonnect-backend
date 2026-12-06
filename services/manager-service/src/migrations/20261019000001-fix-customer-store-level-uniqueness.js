export async function up(queryInterface, Sequelize) {
  const transaction = await queryInterface.sequelize.transaction();

  try {
    // Drop old brand-level unique indexes
    await queryInterface.removeIndex('customers', {
      fields: ['brandId', 'phone'],
      transaction
    }).catch(() => {}); // Ignore if doesn't exist

    await queryInterface.removeIndex('customers', {
      fields: ['brandId', 'email'],
      transaction
    }).catch(() => {});

    await queryInterface.removeIndex('customers', {
      fields: ['brandId', 'shopify_customer_id'],
      transaction
    }).catch(() => {});

    // Create new store-level unique indexes (ignore if already exist)
    // Phone is UNIQUE per store (email is optional, no constraint on email)

    try {
      // For store-specific customers (storeId IS NOT NULL)
      await queryInterface.addIndex('customers', {
        fields: ['brandId', 'storeId', 'phone'],
        where: queryInterface.sequelize.where(
          queryInterface.sequelize.col('storeId'),
          Sequelize.Op.ne,
          null
        ),
        unique: true,
        transaction
      });
    } catch (err) {}

    try {
      // For brand-level customers (storeId IS NULL)
      await queryInterface.addIndex('customers', {
        fields: ['brandId', 'phone'],
        where: queryInterface.sequelize.where(
          queryInterface.sequelize.col('storeId'),
          Sequelize.Op.eq,
          null
        ),
        unique: true,
        transaction
      });
    } catch (err) {}

    try {
      // shopify_customer_id constraints (if needed)
      await queryInterface.addIndex('customers', {
        fields: ['brandId', 'storeId', 'shopify_customer_id'],
        where: queryInterface.sequelize.where(
          queryInterface.sequelize.col('shopify_customer_id'),
          Sequelize.Op.ne,
          null
        ),
        unique: true,
        transaction
      });
    } catch (err) {}

    try {
      await queryInterface.addIndex('customers', {
        fields: ['brandId', 'shopify_customer_id'],
        where: queryInterface.sequelize.where(
          queryInterface.sequelize.col('storeId'),
          Sequelize.Op.eq,
          null
        ),
        unique: true,
        transaction
      });
    } catch (err) {}


    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }
}

export async function down(queryInterface, Sequelize) {
  const transaction = await queryInterface.sequelize.transaction();

  try {
    // Remove new store-level indexes
    await queryInterface.removeIndex('customers', {
      fields: ['brandId', 'storeId', 'phone'],
      transaction
    }).catch(() => {});

    await queryInterface.removeIndex('customers', {
      fields: ['brandId', 'phone'],
      transaction
    }).catch(() => {});

    await queryInterface.removeIndex('customers', {
      fields: ['brandId', 'storeId', 'shopify_customer_id'],
      transaction
    }).catch(() => {});

    await queryInterface.removeIndex('customers', {
      fields: ['brandId', 'shopify_customer_id'],
      transaction
    }).catch(() => {});

    // Recreate old brand-level unique indexes
    await queryInterface.addIndex('customers', {
      fields: ['brandId', 'phone'],
      unique: true,
      transaction
    });

    await queryInterface.addIndex('customers', {
      fields: ['brandId', 'shopify_customer_id'],
      unique: true,
      transaction
    });

    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }
}
