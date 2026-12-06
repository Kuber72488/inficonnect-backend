'use strict';

// ─────────────────────────────────────────────────────────────────────────
// BRAND DELETE = ALL BRAND DATA DELETE.
//
// Deleting a brand (a row in "users") currently fails with
// "violates foreign key constraint ..._brandId_fkey" for any table that has
// a real FK to "users" but no ON DELETE behaviour (e.g. "roles" — see the
// application-level fix in master.service.js `deleted()`), and silently
// leaves *orphaned* rows behind in every table that has a "brandId" column
// but no FK at all (most of them — Sequelize never created one).
//
// This migration makes brand deletion actually cascade at the DB level, so
// application code doesn't need to remember every brand-scoped table by
// hand (and never misses a newly-added one again):
//   - CASCADE_TABLES: rows exclusively owned by one brand — deleted with it.
//   - EXISTING_FK_TABLES: already have a "brandId" FK (created by a
//     Sequelize `belongsTo(User, { foreignKey: 'brandId' })` association
//     with no onDelete) — just needs ON DELETE CASCADE added.
//   - SET_NULL_TABLES: brandId is an optional reference on independent
//     data (e.g. a public contact-form inquiry) — keep the row, drop the
//     dangling link instead of deleting real data.
//
// Deliberately EXCLUDED: "plans" — its brandId means "created by" (often
// ENS itself), not "belongs to". A plan can be public/shared across every
// brand, so cascading on it could delete a plan (and everything referencing
// it) that other brands still depend on. "users" itself is also excluded —
// self-referential (a brand's own sub-users) is already handled correctly
// in application code (master.service.js `deleted()` step 5), so a DB-level
// cascade there isn't fixing a real bug and isn't worth the added risk on
// the single most central table in the schema.
//
// "billing_transactions" and "ens_pdf_brand_pushes" are also excluded from
// both cascade and deletion — financial/audit history must survive brand
// deletion. Their FK is dropped (DROP_CONSTRAINT_ONLY_TABLES) and not
// replaced, so the row — and its original brandId value — stays intact,
// just no longer enforced against "users".
// ─────────────────────────────────────────────────────────────────────────

const CASCADE_TABLES = [
    'products', 'product_variants', 'orders', 'order_items', 'carts', 'wishlists',
    'customers', 'catalogues', 'catalogue_stores', 'catalogue_notes',
    'campaigns', 'campaign_stores', 'campaign_customers', 'campaign_catalogues',
    'coupons', 'cart_quotes', 'stores', 'store_users', 'store_usage_counters',
    'staff_availabilities', 'appointments', 'reminder_settings', 'microsite_hits',
    'microsite_configs', 'note_configurations', 'email_templates',
    'attribute_categories', 'attributes', 'attribute_values',
    'user_types', 'role_permissions', 'integrations',
    'plan_orders', 'plan_usages', 'plan_brand_overrides',
];

// Already has a "brandId" FK to "users" (via a Sequelize belongsTo
// association) — only the ON DELETE behaviour needs upgrading.
const EXISTING_FK_TABLES = ['roles', 'brand_settings', 'appearance_themes'];

const SET_NULL_TABLES = ['contact_forms'];

// Already has a "brandId" FK to "users" too, but this data must NEVER be
// deleted or cascaded — just drop the constraint so it stops blocking brand
// deletion, without replacing it with anything.
const DROP_CONSTRAINT_ONLY_TABLES = ['billing_transactions', 'ens_pdf_brand_pushes'];

async function addCascadeConstraint(sequelize, table, onDelete) {
    const constraintName = `${table}_brandId_fkey`;
    try {
        await sequelize.query(`
            ALTER TABLE "${table}"
            ADD CONSTRAINT "${constraintName}"
            FOREIGN KEY ("brandId") REFERENCES "users"("id") ON DELETE ${onDelete};
        `);
    } catch (err) {
        if (/already exists/i.test(err.message)) return;
        if (/does not exist/i.test(err.message)) {
            console.log(`[cascade-delete-brand-data] Skipping "${table}" — table/column not found in this environment.`);
            return;
        }
        throw err;
    }
}

module.exports = {
    up: async (queryInterface) => {
        const sequelize = queryInterface.sequelize;

        for (const table of CASCADE_TABLES) {
            // Any row whose brandId no longer matches a real user is already
            // orphaned/garbage data (left behind by incomplete deletes before
            // this fix existed) — clean it up so the constraint below can
            // actually be created.
            await sequelize.query(`
                DELETE FROM "${table}"
                WHERE "brandId" IS NOT NULL
                  AND "brandId" NOT IN (SELECT id FROM "users");
            `).catch((err) => {
                if (!/does not exist/i.test(err.message)) throw err;
            });

            await addCascadeConstraint(sequelize, table, 'CASCADE');
        }

        for (const table of EXISTING_FK_TABLES) {
            await sequelize.query(`
                ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "${table}_brandId_fkey";
            `).catch(() => { });
            await addCascadeConstraint(sequelize, table, 'CASCADE');
        }

        for (const table of SET_NULL_TABLES) {
            await sequelize.query(`
                UPDATE "${table}"
                SET "brandId" = NULL
                WHERE "brandId" IS NOT NULL
                  AND "brandId" NOT IN (SELECT id FROM "users");
            `).catch((err) => {
                if (!/does not exist/i.test(err.message)) throw err;
            });
            await addCascadeConstraint(sequelize, table, 'SET NULL');
        }

        for (const table of DROP_CONSTRAINT_ONLY_TABLES) {
            await sequelize.query(`
                ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "${table}_brandId_fkey";
            `).catch((err) => {
                if (!/does not exist/i.test(err.message)) throw err;
            });
        }
    },

    down: async (queryInterface) => {
        const sequelize = queryInterface.sequelize;
        const all = [...CASCADE_TABLES, ...EXISTING_FK_TABLES, ...SET_NULL_TABLES];
        for (const table of all) {
            await sequelize.query(`ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "${table}_brandId_fkey";`).catch(() => { });
        }
        // billing_transactions / ens_pdf_brand_pushes: constraint was only
        // dropped, never replaced, so there's nothing to restore for them —
        // rolling back would need re-adding the original NO ACTION FK, which
        // isn't safe to do blindly (rows may reference brands deleted since).
        //
        // Note: rows deleted by the cleanup step in `up` for CASCADE_TABLES
        // (orphaned brandId references) cannot be restored.
    },
};
