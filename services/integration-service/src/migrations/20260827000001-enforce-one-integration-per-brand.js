'use strict';

module.exports = {
    up: async (queryInterface) => {
        // 1. Business rule: ONE BRAND = ONE INTEGRATION RECORD.
        //    Prior to this fix, reconnecting Shopify OAuth (or re-submitting the
        //    old manual-token flow) could create duplicate rows for the same
        //    brandId. Before we can add a unique constraint on brandId, collapse
        //    any pre-existing duplicates down to one row per brand — the row
        //    with the highest id (most recently created) is kept, older
        //    duplicates for that brand are removed.
        await queryInterface.sequelize.query(`
            DELETE FROM "integrations" a
            USING "integrations" b
            WHERE a."brandId" = b."brandId"
              AND a.id < b.id;
        `);

        // 2. Drop the old composite unique index on (brandId, domainName) —
        //    that allowed the same brand to have multiple rows as long as the
        //    domain differed, which is exactly the duplicate-row bug.
        await queryInterface.removeIndex('integrations', ['brandId', 'domainName']).catch(() => { });

        // 3. Enforce the rule at the DB level: brandId alone must be unique.
        //    Only swallow "already exists" (safe re-run) — any other failure
        //    (e.g. the dedup above missed rows) must surface, since a silent
        //    failure here would leave the app relying on a constraint that
        //    was never actually created.
        await queryInterface.addIndex('integrations', ['brandId'], {
            unique: true,
            name: 'integrations_brand_id_unique',
        }).catch((err) => {
            if (!/already exists/i.test(err.message)) throw err;
        });
    },

    down: async (queryInterface) => {
        // Note: rows deleted in `up` (duplicate brand rows) cannot be restored.
        await queryInterface.removeIndex('integrations', 'integrations_brand_id_unique').catch(() => { });
        await queryInterface.addIndex('integrations', ['brandId', 'domainName'], {
            unique: true,
        }).catch(() => { });
    },
};
