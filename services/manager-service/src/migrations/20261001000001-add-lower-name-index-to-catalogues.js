'use strict';

// ─────────────────────────────────────────────────────────────────────────
// Catalogue duplicate-name check ke liye functional index.
// Create/rename pe ye query chalti hai:
//   WHERE brandId = ? AND storeId = ? AND lower(name) = ?
// Plain index yahan kaam nahi karta, kyunki name jaisa stored hai waisa hi
// index hota hai — lower(name) uska match nahi. Isliye lower(name) ko hi
// index me daala gaya hai. Non-unique rakha hai: existing duplicates ko
// break kiye bina sirf lookup tez karna maqsad hai, uniqueness service
// layer (catalogue.service.js / superAdminCatalogue.service.js) enforce
// karti hai.
// ─────────────────────────────────────────────────────────────────────────
const INDEX_NAME = 'idx_catalogues_brand_store_lower_name';

module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.query(`
            CREATE INDEX IF NOT EXISTS "${INDEX_NAME}"
            ON "catalogues" ("brandId", "storeId", lower("name"));
        `);
    },

    async down(queryInterface) {
        await queryInterface.sequelize.query(`
            DROP INDEX IF EXISTS "${INDEX_NAME}";
        `);
    },
};
