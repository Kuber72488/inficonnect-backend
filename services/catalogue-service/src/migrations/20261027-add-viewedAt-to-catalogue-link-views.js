export const up = async (queryInterface, Sequelize) => {
  await queryInterface.addColumn('catalogue_link_views', 'viewedAt', {
    type: Sequelize.DATE,
    allowNull: false,
    defaultValue: Sequelize.NOW,
  });
};

export const down = async (queryInterface) => {
  await queryInterface.removeColumn('catalogue_link_views', 'viewedAt');
};
