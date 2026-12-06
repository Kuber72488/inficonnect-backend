export const up = async (queryInterface, Sequelize) => {
  await queryInterface.createTable('users', {
    id: {
      type:         Sequelize.UUID,
      defaultValue: Sequelize.UUIDV4,
      primaryKey:   true,
    },
    name: {
      type:      Sequelize.STRING,
      allowNull: false,
    },
    email: {
      type:      Sequelize.STRING,
      allowNull: false,
      unique:    true,
    },
    password: {
      type:      Sequelize.STRING,
      allowNull: false,
    },
    role: {
      type:         Sequelize.ENUM('super_admin', 'admin', 'manager', 'user', 'guest'),
      defaultValue: 'user',
    },
    parentId:  { type: Sequelize.UUID,    allowNull: true },
    isActive:  { type: Sequelize.BOOLEAN, defaultValue: true },
    createdBy: { type: Sequelize.STRING,  allowNull: true },
    updatedBy: { type: Sequelize.STRING,  allowNull: true },
    createdAt: { type: Sequelize.DATE,    allowNull: false },
    updatedAt: { type: Sequelize.DATE,    allowNull: false },
  });
};

export const down = async (queryInterface) => {
  await queryInterface.dropTable('users');
};
