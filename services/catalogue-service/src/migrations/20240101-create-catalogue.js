export const up = async (queryInterface, Sequelize) => {
  await queryInterface.createTable('catalogue_items', {
    id:          { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
    name:        { type: Sequelize.STRING,      allowNull: false },
    description: { type: Sequelize.TEXT,        allowNull: true },
    category:    { type: Sequelize.STRING(100), allowNull: true },
    price:       { type: Sequelize.DECIMAL(10, 2), allowNull: true },
    metadata:    { type: Sequelize.JSONB,       defaultValue: {} },
    parentId:    { type: Sequelize.UUID,        allowNull: true },
    isActive:    { type: Sequelize.BOOLEAN,     defaultValue: true },
    createdBy:   { type: Sequelize.STRING,      allowNull: true },
    updatedBy:   { type: Sequelize.STRING,      allowNull: true },
    createdAt:   { type: Sequelize.DATE,        allowNull: false },
    updatedAt:   { type: Sequelize.DATE,        allowNull: false },
  });
};

export const down = async (queryInterface) => {
  await queryInterface.dropTable('catalogue_items');
};
