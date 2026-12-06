import { Op, Sequelize } from 'sequelize';
import {
    sequelize,
    Store, StoreUser, StoreProduct,
    Catalogue, Product, ProductVariant, Appointment, Integration,
    Customer, Role, AppearanceTheme, BrandSetting, PlanOrder,
    Cart, CartItem, Order, MicrositeHit, CatalogueStore, CatalogueLinkView,
    CatalogueProduct, Wishlist, WishlistItem
} from '../../../../shared/models/index.js';

// ─────────────────────────────────────────────────────────────────────────
// ✅ DATE-RANGE RESOLUTION — "date wise filter" ke liye
//
// Query params: ?range=today|7d|30d|90d|all  OR  ?from=YYYY-MM-DD&to=YYYY-MM-DD
// from/to diya ho to wo range se priority leta hai (custom window).
// Koi bhi na ho to default 'all' (poora data).
// ─────────────────────────────────────────────────────────────────────────
function resolveDateRange({ range, from, to } = {}) {
    const withPrevPeriod = ({ start, end, label }) => {
        if (!start) return { start, end, label, prevStart: null, prevEnd: null };
        const effectiveEnd = end ? end.getTime() : Date.now();
        const durationMs = effectiveEnd - start.getTime();
        const prevEnd = new Date(start.getTime() - 1);
        const prevStart = new Date(start.getTime() - durationMs);
        return { start, end, label, prevStart, prevEnd };
    };

    if (from || to) {
        return withPrevPeriod({
            start: from ? new Date(`${from}T00:00:00`) : null,
            end: to ? new Date(`${to}T23:59:59`) : null,
            label: from && to ? `${from} to ${to}` : (from ? `From ${from}` : `Until ${to}`),
        });
    }

    const now = new Date();
    switch ((range || 'all').toLowerCase()) {
        case 'today': {
            const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
            return withPrevPeriod({ start, end: now, label: 'Today' });
        }
        case '7d': {
            const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            return withPrevPeriod({ start, end: now, label: 'Last 7 days' });
        }
        case '30d': {
            const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
            return withPrevPeriod({ start, end: now, label: 'Last 30 days' });
        }
        case '90d': {
            const start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
            return withPrevPeriod({ start, end: now, label: 'Last 90 days' });
        }
        case 'all':
        default:
            return { start: null, end: null, label: 'All time', prevStart: null, prevEnd: null };
    }
}

// current vs previous-period % change
function computeTrendPct(current, prev) {
    if (typeof current !== 'number' || typeof prev !== 'number') return null;
    if (prev === 0) return current > 0 ? 100 : 0;
    return Math.round(((current - prev) / prev) * 100);
}

// ─────────────────────────────────────────────────────────────────────────
// ✅ DATE FILTER HELPER
// ─────────────────────────────────────────────────────────────────────────
function withDateRange(where, field, start, end) {
    if (!start && !end) return where;
    const cond = {};
    if (start) cond[Op.gte] = start;
    if (end) cond[Op.lte] = end;
    return { ...where, [field]: cond };
}

// ─────────────────────────────────────────────────────────────────────────
// ✅ USER / ROLE / STORE SCOPE RESOLVER
// ─────────────────────────────────────────────────────────────────────────
const ADMIN_ROLES = ['manager'];  // Only manager role gets admin-level view

async function resolveUserScope(user) {
    const isSuperAdmin = user?.userType === 'super_admin' || user?.userType === 'ens';
    const userId = user?.userId || user?.id || null;
    const userType = user?.userType || null;
    let storeId = user?.storeId ? Number(user.storeId) : null;

    if (!isSuperAdmin && !storeId && userId) {
        try {
            const assignment = await StoreUser.findOne({ where: { userId } });
            if (assignment?.storeId) {
                storeId = Number(assignment.storeId);
            }
        } catch (e) {}
    }

    const isAdminRole = ADMIN_ROLES.includes(userType);

    return {
        brandId: user?.brandId,
        userId,
        userType,
        storeId,
        isSuperAdmin,
        isAdminRole,
    };
}

// ─────────────────────────────────────────────────────────────────────────
// ✅ MODULE-WISE KPI RESOLVERS (Scoped by Role & Store)
// ─────────────────────────────────────────────────────────────────────────

async function getStoreKpis({ brandId, scope, start, end }) {
    let where = { brandId };
    if (!scope?.isSuperAdmin) {
        if (scope?.storeId) {
            where.id = scope.storeId;
        } else {
            where.id = -1;
        }
    }

    // Total existing/active stores for brand or scoped store
    const totalStores = await Store.count({
        where,
    });

    return {
        module: 'Stores',
        kpis: [
            { key: 'totalStores', label: 'Total Stores', value: totalStores },
        ],
    };
}

async function getStaffKpis({ brandId, scope, start, end }) {
    let rows;

    // Super admin: see ALL staff in brand (EXCLUDING super_admin users)
    if (scope?.isSuperAdmin) {
        rows = await sequelize.query(
            `SELECT DISTINCT u.id as "userId", u."userType" FROM users u
             WHERE u."brandId" = :brandId AND u."isActive" = true AND u."userType" != 'super_admin'`,
            { replacements: { brandId }, type: sequelize.QueryTypes.SELECT }
        );
    }
    // Admin role: see ALL staff in their own store (EXCLUDING super_admin users)
    else if (scope?.isAdminRole && scope?.storeId) {
        rows = await sequelize.query(
            `SELECT DISTINCT u.id as "userId", u."userType" FROM users u
             INNER JOIN store_users su ON u.id = su."userId"
             WHERE su."storeId" = :storeId AND u."isActive" = true AND u."userType" != 'super_admin'`,
            { replacements: { storeId: scope.storeId }, type: sequelize.QueryTypes.SELECT }
        );
    }
    // Regular staff: cannot access staff analytics (filtered by getReadableModules)
    else {
        rows = [];
    }

    // console.log('[Analytics] Staff Query Result:', { rowCount: rows.length, rows, isSuperAdmin: scope?.isSuperAdmin, storeId: scope?.storeId });

    const uniqueUserIds = new Set(rows.map((r) => r.userId));

    const countsByType = rows.reduce((acc, r) => {
        const type = r.userType || 'unspecified';
        if (!acc[type]) acc[type] = new Set();
        acc[type].add(r.userId);
        return acc;
    }, {});

    const typeKpis = Object.entries(countsByType)
        .sort((a, b) => b[1].size - a[1].size)
        .map(([type, idSet]) => ({
            key: `staffType_${type}`,
            label: type.charAt(0).toUpperCase() + type.slice(1),
            value: idSet.size,
        }));

    // totalStaff = sum of all type counts
    const totalStaffCount = typeKpis.reduce((sum, kpi) => sum + kpi.value, 0);
    // console.log('[Analytics] Staff KPIs:', { totalStaffCount, typeKpis });

    return {
        module: 'Staff',
        kpis: [
            { key: 'totalStaff', label: 'Total Staff', value: totalStaffCount },
            ...typeKpis,
        ],
    };
}

async function getCatalogueKpis({ brandId, scope, start, end }) {
    let where = { brandId };

    if (!scope?.isSuperAdmin) {
        if (scope?.isAdminRole && scope?.storeId) {
            const assignedRecords = await CatalogueStore.findAll({
                where: { storeId: scope.storeId, brandId },
                attributes: ['catalogueId']
            });
            const assignedCatalogueIds = assignedRecords.map(a => a.catalogueId);

            where[Op.or] = [
                { storeId: scope.storeId },
                ...(assignedCatalogueIds.length ? [{ id: { [Op.in]: assignedCatalogueIds } }] : [])
            ];
        } else {
            where.id = -1;
        }
    }

    const base = withDateRange(where, 'createdAt', start, end);
    const [total, active, shared] = await Promise.all([
        Catalogue.count({ where: base }),
        Catalogue.count({ where: { ...base, isActive: true } }),
        Catalogue.count({ where: { ...base, sharedAt: { [Op.ne]: null } } }),
    ]);

    return {
        module: 'Catalogue',
        kpis: [
            { key: 'totalCatalogues', label: 'Total Catalogues', value: total },
            { key: 'activeCatalogues', label: 'Active Catalogues', value: active },
            { key: 'sharedCatalogues', label: 'Shared Catalogues', value: shared },
        ],
    };
}

async function getProductKpis({ brandId, scope, start, end }) {
    let where = { brandId };

    if (!scope?.isSuperAdmin) {
        let storeId = scope?.storeId;
        if (!storeId && scope?.userId && !scope?.isAdminRole) {
            const staffStore = await StoreUser.findOne({ where: { userId: scope.userId } });
            storeId = staffStore?.storeId;
        }

        if (storeId) {
            const storeProducts = await StoreProduct.findAll({
                where: { brandId, storeId },
                include: [
                    {
                        model: Product,
                        as: 'product',
                        where: { brandId },
                        required: true,
                    },
                    {
                        model: ProductVariant,
                        as: 'variant',
                        required: true,
                    }
                ],
                attributes: ['productId']
            });
            const productIds = [...new Set(storeProducts.map(sp => sp.productId))];
            where.id = { [Op.in]: productIds.length ? productIds : [-1] };
        } else {
            where.id = -1;
        }
    }

    const base = withDateRange(where, 'createdAt', start, end);
    const [total, active, outOfStock] = await Promise.all([
        Product.count({ where: base }),
        Product.count({ where: { ...base, status: 'active' } }),
        Product.count({ where: { ...base, inventory_status: 'out_of_stock' } }),
    ]);

    return {
        module: 'Products',
        kpis: [
            { key: 'totalProducts', label: 'Total Products', value: total },
            { key: 'activeProducts', label: 'Active Products', value: active },
            { key: 'outOfStockProducts', label: 'Out of Stock', value: outOfStock },
        ],
    };
}

async function getAppointmentKpis({ brandId, scope, start, end }) {
    const today = new Date().toISOString().slice(0, 10);
    let where = { brandId };

    if (!scope?.isSuperAdmin) {
        if (scope?.isAdminRole && scope?.storeId) {
            where.storeId = scope.storeId;
        } else {
            where.staffId = scope?.userId ?? -1;
        }
    } else {
        // SuperAdmin: only count appointments from ACTIVE stores (exclude deleted)
        const { Store } = await import('../../../../shared/models/index.js');
        const activeStores = await Store.findAll({
            where: { brandId, isActive: true },
            attributes: ['id'],
            raw: true
        });
        where.storeId = { [Op.in]: activeStores.map(s => s.id) };
    }

    const plus60 = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const effEnd = end ? (end > plus60 ? end : plus60) : end;
    const base = withDateRange(where, 'date', start, effEnd);

    const upcomingWhere = {
        ...base,
        status: { [Op.in]: ['pending', 'confirmed'] },
        date: { [Op.gte]: today, ...(base.date?.[Op.lte] ? { [Op.lte]: base.date[Op.lte] } : {}) }
    };

    const [total, upcoming, completed, closed] = await Promise.all([
        Appointment.count({ where: base }),
        Appointment.count({ where: upcomingWhere }),
        Appointment.count({ where: { ...base, status: 'completed' } }),
        Appointment.count({ where: { ...base, status: 'closed' } }),
    ]);

    return {
        module: 'Appointments',
        kpis: [
            { key: 'totalAppointments', label: 'Total Appointments', value: total },
            { key: 'upcomingAppointments', label: 'Upcoming', value: upcoming },
            { key: 'completedAppointments', label: 'Completed', value: completed },
            { key: 'closedAppointments', label: 'Closed', value: closed },
        ],
    };
}

async function getMicrositeFunnelKpis({ brandId, scope, start, end }) {
    let hitWhere = { brandId };
    let catalogueWhere = { brandId, sharedAt: { [Op.ne]: null } };
    let catalogueLinkViewWhere = { brandId };
    let cartWhere = { brandId };
    let orderWhere = { brandId };

    if (!scope?.isSuperAdmin) {
        if (scope?.isAdminRole && scope?.storeId) {
            hitWhere.storeId = scope.storeId;
            orderWhere.storeId = scope.storeId;

            const assignedRecords = await CatalogueStore.findAll({
                where: { storeId: scope.storeId, brandId },
                attributes: ['catalogueId']
            });
            const assignedCatalogueIds = assignedRecords.map(a => a.catalogueId);
            const storeCatalogues = await Catalogue.findAll({
                where: {
                    brandId,
                    [Op.or]: [
                        { storeId: scope.storeId },
                        ...(assignedCatalogueIds.length ? [{ id: { [Op.in]: assignedCatalogueIds } }] : [])
                    ]
                },
                attributes: ['id']
            });
            const storeCatIds = storeCatalogues.map(c => c.id);

            catalogueWhere.id = { [Op.in]: storeCatIds.length ? storeCatIds : [-1] };
            catalogueLinkViewWhere.catalogueId = { [Op.in]: storeCatIds.length ? storeCatIds : [-1] };
            cartWhere.catalogueId = { [Op.in]: storeCatIds.length ? storeCatIds : [-1] };
        } else {
            hitWhere.id = -1;
            catalogueWhere.id = -1;
            catalogueLinkViewWhere.id = -1;
            cartWhere.id = -1;
            orderWhere.id = -1;
        }
    }

    const baseHits = withDateRange(hitWhere, 'createdAt', start, end);
    const baseCatalogues = withDateRange(catalogueWhere, 'sharedAt', start, end);
    const baseCatalogueLinkViews = withDateRange(catalogueLinkViewWhere, 'viewedAt', start, end);
    const baseCarts = withDateRange(cartWhere, 'createdAt', start, end);
    const baseOrders = withDateRange(orderWhere, 'createdAt', start, end);

    const [linksShared, linksViewed, cartCreated, totalOrders] = await Promise.all([
        Catalogue.count({ where: baseCatalogues }),
        CatalogueLinkView.count({ where: baseCatalogueLinkViews }),
        Cart.count({ where: baseCarts }),
        Order.count({ where: baseOrders }),
    ]);

    return {
        module: 'Microsite & Orders Funnel',
        kpis: [
            { key: 'linksShared', label: 'Shared Links Sent', value: linksShared },
            { key: 'linksViewed', label: 'Shared Links Viewed', value: linksViewed },
            { key: 'cartCreated', label: 'Carts Created', value: cartCreated },
            { key: 'totalOrders', label: 'Total Orders', value: totalOrders },
        ],
    };
}

async function getIntegrationKpis({ brandId, start, end }) {
    // const base = withDateRange({ brandId }, 'createdAt', start, end);
    // Integration is brand-level, NOT time-dependent
    // Brand can have only ONE integration (unique constraint)
    // So count is always 0 or 1, regardless of date range
    const base = { brandId };  // NO date filtering
    const [total, active, autoSyncOn] = await Promise.all([
        Integration.count({ where: base }),
        Integration.count({ where: { ...base, status: 'active' } }),
        Integration.count({ where: { ...base, autoSyncEnabled: true } }),
    ]);

    return {
        module: 'Integrations',
        kpis: [
            { key: 'totalIntegrations', label: 'Total Integrations', value: total },
            { key: 'activeIntegrations', label: 'Active Integrations', value: active },
            { key: 'autoSyncEnabled', label: 'Auto-Sync On', value: autoSyncOn },
        ],
    };
}

async function getCustomerKpis({ brandId, scope, start, end }) {
    let where = { brandId };
    if (!scope?.isSuperAdmin) {
        if (scope?.isAdminRole && scope?.storeId) {
            where.storeId = scope.storeId;
        } else if (scope?.userId) {
            const staffStore = await StoreUser.findOne({ where: { userId: scope.userId } });
            if (staffStore?.storeId) {
                where.storeId = staffStore.storeId;
            } else {
                where.id = -1;
            }
        } else {
            where.id = -1;
        }
    }

    const base = withDateRange(where, 'createdAt', start, end);
    const [total, active] = await Promise.all([
        // Count unique customers by phone (brandId + phone = unique customer)
        Customer.count({ where: base, distinct: 'phone' }),
        Customer.count({ where: { ...base, isActive: true }, distinct: 'phone' }),
    ]);

    return {
        module: 'Customers',
        kpis: [
            { key: 'totalCustomers', label: 'Total Customers (Unique by Phone)', value: total },
            { key: 'activeCustomers', label: 'Active Customers (Unique by Phone)', value: active },
        ],
    };
}

async function getRoleKpis({ brandId, start, end }) {
    const base = withDateRange({ brandId }, 'createdAt', start, end);
    const [total, active] = await Promise.all([
        Role.count({ where: base }),
        Role.count({ where: { ...base, isActive: true } }),
    ]);

    return {
        module: 'Roles',
        kpis: [
            { key: 'totalRoles', label: 'Total Roles', value: total },
            { key: 'activeRoles', label: 'Active Roles', value: active },
        ],
    };
}

async function getAppearanceKpis({ brandId }) {
    const theme = await AppearanceTheme.findOne({ where: { brandId } });

    return {
        module: 'Appearance',
        kpis: [
            { key: 'themeConfigured', label: 'Theme Configured', value: !!theme },
            { key: 'themeActive', label: 'Theme Active', value: !!theme?.isActive },
            { key: 'micrositeLive', label: 'Microsite Domain Set', value: !!theme?.micrositeDomain },
        ],
    };
}

async function getSettingsKpis({ brandId }) {
    const settings = await BrandSetting.findOne({ where: { brandId } });

    return {
        module: 'Settings',
        kpis: [
            { key: 'brandConfigured', label: 'Brand Settings Saved', value: !!settings },
            { key: 'emailConfigured', label: 'Email (SMTP) Configured', value: !!settings?.smtpHost },
            { key: 'paymentGatewayConfigured', label: 'Payment Gateway Configured', value: !!settings?.razorpayKeyId },
        ],
    };
}

async function getBillingKpis({ brandId, start, end }) {
    const base = withDateRange({ brandId }, 'createdAt', start, end);
    const [totalOrders, paidOrders, pendingOrders] = await Promise.all([
        PlanOrder.count({ where: base }),
        PlanOrder.count({ where: { ...base, status: 'paid' } }),
        PlanOrder.count({ where: { ...base, status: 'created' } }),
    ]);

    return {
        module: 'Payment & Billing',
        kpis: [
            { key: 'totalOrders', label: 'Total Orders', value: totalOrders },
            { key: 'paidOrders', label: 'Paid Orders', value: paidOrders },
            { key: 'pendingOrders', label: 'Pending Orders', value: pendingOrders },
        ],
    };
}

// ─────────────────────────────────────────────────────────────────────────
// ✅ TOP 5 PERFORMING STORES LEADERBOARD
// ─────────────────────────────────────────────────────────────────────────

async function getTopStoresLeaderboard({ brandId, scope, start, end }) {
    try {
        if (!scope?.isSuperAdmin && !scope?.isAdminRole) {
            return {
                topStoresByCatalogueShares: [],
                topStoresByAppointments: []
            };
        }

        const catalogueDateCond = start || end ? withDateRange({}, 'sharedAt', start, end).sharedAt : { [Op.ne]: null };
        
        // 1. Fetch all shared catalogues for brand
        const sharedCatalogues = await Catalogue.findAll({
            where: {
                brandId,
                sharedAt: catalogueDateCond,
            },
            attributes: ['id', 'storeId'],
            raw: true
        });

        const sharedCatIdSet = new Set(sharedCatalogues.map(c => c.id));

        // 2. Fetch catalogue-store assignments
        const catStores = await CatalogueStore.findAll({
            where: { brandId },
            attributes: ['catalogueId', 'storeId'],
            raw: true
        });

        // 3. Map storeId -> Set of shared catalogue IDs
        const storeShareMap = new Map();
        sharedCatalogues.forEach(c => {
            if (c.storeId && (scope?.isSuperAdmin || scope.storeId === c.storeId)) {
                if (!storeShareMap.has(c.storeId)) storeShareMap.set(c.storeId, new Set());
                storeShareMap.get(c.storeId).add(c.id);
            }
        });

        catStores.forEach(cs => {
            if (sharedCatIdSet.has(cs.catalogueId) && (scope?.isSuperAdmin || scope.storeId === cs.storeId)) {
                if (!storeShareMap.has(cs.storeId)) storeShareMap.set(cs.storeId, new Set());
                storeShareMap.get(cs.storeId).add(cs.catalogueId);
            }
        });

        const catalogueShareRows = Array.from(storeShareMap.entries())
            .map(([sId, set]) => ({ storeId: Number(sId), totalShares: set.size }))
            .sort((a, b) => b.totalShares - a.totalShares)
            .slice(0, 5);

        const apptDateCond = start || end ? withDateRange({}, 'date', start, end).date : undefined;
        const allAppts = await Appointment.findAll({
            where: {
                brandId,
                ...(apptDateCond ? { date: apptDateCond } : {}),
                ...(scope?.isSuperAdmin ? {} : { staffId: scope?.userId ?? -1 }),
            },
            attributes: ['id', 'staffId', 'catalogueId'],
            raw: true
        });

        const staffIds = [...new Set(allAppts.map(a => a.staffId).filter(Boolean))];
        const storeUsers = staffIds.length > 0 ? await StoreUser.findAll({
            where: { userId: staffIds },
            attributes: ['userId', 'storeId'],
            raw: true
        }) : [];

        const userToStore = new Map(storeUsers.map(su => [su.userId, su.storeId]));
        const storeCountMap = {};
        for (const appt of allAppts) {
            const sId = userToStore.get(appt.staffId);
            if (sId && (scope?.isSuperAdmin || scope.storeId === sId)) {
                storeCountMap[sId] = (storeCountMap[sId] || 0) + 1;
            }
        }

        const appointmentRows = Object.entries(storeCountMap)
            .map(([sId, count]) => ({ storeId: Number(sId), totalAppointments: count }))
            .sort((a, b) => b.totalAppointments - a.totalAppointments)
            .slice(0, 5);

        const storeIds = [...new Set([
            ...catalogueShareRows.map(r => Number(r.storeId)),
            ...appointmentRows.map(r => Number(r.storeId))
        ].filter(Boolean))];

        const storeRecords = storeIds.length > 0
            ? await Store.findAll({
                where: { id: storeIds, brandId },
                attributes: ['id', 'storeCode', 'storeDetails'],
                raw: true
            })
            : [];

        const storeMap = new Map(storeRecords.map(s => [
            s.id,
            {
                id: s.id,
                storeCode: s.storeCode,
                name: s.storeDetails?.name || s.storeDetails?.storeName || s.storeCode || `Store #${s.id}`
            }
        ]));

        const topStoresByCatalogueShares = catalogueShareRows.map(r => ({
            storeId: Number(r.storeId),
            storeCode: storeMap.get(Number(r.storeId))?.storeCode || `STORE-${r.storeId}`,
            storeName: storeMap.get(Number(r.storeId))?.name || `Store #${r.storeId}`,
            sharesCount: Number(r.totalShares || 0),
        }));

        const topStoresByAppointments = appointmentRows.map(r => ({
            storeId: Number(r.storeId),
            storeCode: storeMap.get(Number(r.storeId))?.storeCode || `STORE-${r.storeId}`,
            storeName: storeMap.get(Number(r.storeId))?.name || `Store #${r.storeId}`,
            appointmentsCount: Number(r.totalAppointments || 0),
        }));

        return {
            topStoresByCatalogueShares,
            topStoresByAppointments
        };
    } catch (err) {
        console.error('[Analytics Leaderboard Error]', err.message);
        return {
            topStoresByCatalogueShares: [],
            topStoresByAppointments: []
        };
    }
}

// ─────────────────────────────────────────────────────────────────────────
// ✅ DETAILED CATALOGUE-LINK VIEW TRACKING (per customer + per catalogue)
//
// Both "linksViewed" KPI (line 350) and this detailed view use the SAME
// CatalogueLinkView source data, just displayed differently:
// - linksViewed: Total count (e.g., 192)
// - catalogueLinkViews: Same 192, grouped by (customerId, catalogueId)
//   with full per-view timestamp list for deeper analysis
// ─────────────────────────────────────────────────────────────────────────
async function getCatalogueLinkViewDetails({ brandId, scope, start, end, page = 1, limit = 20 }) {
    page = Number(page);
    limit = Number(limit);
    const offset = (page - 1) * limit;
    // Catalogue link views: super admin sees all, admin roles see their store, staff see their catalogues
    try {
        let catalogueWhere = { brandId };

        if (scope?.isSuperAdmin) {
            // Super admin: all brand catalogues
        } else if (scope?.isAdminRole && scope?.storeId) {
            // Admin roles: store catalogues
            const assignedRecords = await CatalogueStore.findAll({
                where: { storeId: scope.storeId, brandId },
                attributes: ['catalogueId']
            });
            const assignedCatalogueIds = assignedRecords.map((a) => a.catalogueId);
            catalogueWhere[Op.or] = [
                { storeId: scope.storeId },
                ...(assignedCatalogueIds.length ? [{ id: { [Op.in]: assignedCatalogueIds } }] : [])
            ];
        } else if (scope?.userId) {
            // Regular staff: their own catalogues' views
            const staffCatalogues = await Catalogue.findAll({
                where: { brandId, staffId: scope.userId },
                attributes: ['id'],
                raw: true,
            });
            const catalogueIds = staffCatalogues.map(c => c.id);
            if (!catalogueIds.length) return [];
            catalogueWhere.id = { [Op.in]: catalogueIds };
        } else {
            return [];
        }

        // Restrict to catalogues this brand/store is actually allowed to see —
        // keeps analytics from one brand from ever leaking into another's.
        const allowedCatalogues = await Catalogue.findAll({ where: catalogueWhere, attributes: ['id'], raw: true });
        const allowedCatalogueIds = allowedCatalogues.map((c) => c.id);
        if (!allowedCatalogueIds.length) return [];

        const viewWhere = withDateRange(
            { brandId, catalogueId: { [Op.in]: allowedCatalogueIds } },
            // 'viewedAt', start, end
            'createdAt', start, end
        );

        // Single JOIN query (no N+1) — pulls catalogue name + store + customer
        // name alongside each view row. Fetch ALL records first (no limit), then group and paginate
        const { count, rows: views } = await CatalogueLinkView.findAndCountAll({
            where: viewWhere,
            // order: [['viewedAt', 'DESC']],
            order: [['createdAt', 'DESC']],
            include: [
                {
                    model: Catalogue, as: 'catalogue', attributes: ['id', 'name', 'storeId'],
                    include: [
                        { model: Store, as: 'store', attributes: ['id', 'storeCode', 'storeDetails'], required: false },
                    ],
                },
                { model: Customer, as: 'customer', attributes: ['id', 'name'] },
            ],
            distinct: true,
        });

        const grouped = new Map();
        for (const v of views) {
            const key = `${v.customerId}_${v.catalogueId}`;
            if (!grouped.has(key)) {
                const store = v.catalogue?.store;
                grouped.set(key, {
                    customerId: v.customerId,
                    customerName: v.customer?.name || null,
                    catalogueId: v.catalogueId,
                    catalogueName: v.catalogue?.name || null,
                    storeId: v.catalogue?.storeId || null,
                    storeName: store?.storeDetails?.name || store?.storeDetails?.storeName || store?.storeCode || null,
                    viewCount: 0,
                    views: [],
                });
            }
            const entry = grouped.get(key);
            entry.viewCount += 1;
            // entry.views.push({ viewedAt: v.viewedAt });
            entry.views.push({ viewedAt: v.createdAt });
        }

        // Now paginate the GROUPED results (not raw records)
        const allGrouped = Array.from(grouped.values());
        const paginatedData = allGrouped.slice(offset, offset + limit);
        const totalGroupedRecords = allGrouped.length;

        const data = paginatedData;
        return {
            totalRecords: totalGroupedRecords,
            totalPages: Math.ceil(totalGroupedRecords / limit),
            currentPage: page,
            limit,
            data
        };
    } catch (err) {
        console.error('[Catalogue Link Views Error]', err.message);
        return {
            totalRecords: 0,
            totalPages: 0,
            currentPage: page,
            limit,
            data: []
        };
    }
}

// ─────────────────────────────────────────────────────────────────────────
// ✅ CATALOGUE-SHARE → CUSTOMER-VISIT TREND (month-wise)
// ─────────────────────────────────────────────────────────────────────────

function monthBounds(monthsAgo) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth() - monthsAgo + 1, 0, 23, 59, 59);
    const label = start.toLocaleString('en-US', { month: 'short', year: 'numeric' });
    return { start, end, label };
}

function monthBucketsBetween(fromDate, toDate) {
    const buckets = [];
    const cursor = new Date(fromDate.getFullYear(), fromDate.getMonth(), 1);
    const last = new Date(toDate.getFullYear(), toDate.getMonth(), 1);

    while (cursor <= last && buckets.length < 24) {
        const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1, 0, 0, 0);
        const end = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0, 23, 59, 59);
        const label = start.toLocaleString('en-US', { month: 'short', year: 'numeric' });
        buckets.push({
            start: start < fromDate ? fromDate : start,
            end: end > toDate ? toDate : end,
            label,
        });
        cursor.setMonth(cursor.getMonth() + 1);
    }
    return buckets;
}

async function getCatalogueShareTrend({ brandId, scope, months = 6, from, to }) {
    let storeCatIds = null;
    if (!scope?.isSuperAdmin) {
        if (scope?.storeId) {
            const assignedRecords = await CatalogueStore.findAll({
                where: { storeId: scope.storeId, brandId },
                attributes: ['catalogueId']
            });
            const assignedCatalogueIds = assignedRecords.map(a => a.catalogueId);
            const storeCatalogues = await Catalogue.findAll({
                where: {
                    brandId,
                    [Op.or]: [
                        { storeId: scope.storeId },
                        ...(assignedCatalogueIds.length ? [{ id: { [Op.in]: assignedCatalogueIds } }] : [])
                    ]
                },
                attributes: ['id']
            });
            storeCatIds = storeCatalogues.map(c => c.id);
        } else {
            storeCatIds = [-1];
        }
    }

    const buckets = (from || to)
        ? monthBucketsBetween(from ? new Date(from) : new Date(to), to ? new Date(to) : new Date())
        : Array.from({ length: Math.min(Math.max(Number(months) || 6, 1), 12) }, (_, i) =>
            monthBounds(Math.min(Math.max(Number(months) || 6, 1), 12) - 1 - i)
        );

    const monthly = await Promise.all(
        buckets.map(async ({ start, end, label }) => {
            const sharedWhere = {
                brandId,
                sharedAt: { [Op.between]: [start, end] },
                ...(storeCatIds !== null ? { id: { [Op.in]: storeCatIds.length ? storeCatIds : [-1] } } : {})
            };

            const [cataloguesShared, sharedCatalogueRows] = await Promise.all([
                Catalogue.count({ where: sharedWhere }),
                Catalogue.findAll({
                    where: { ...sharedWhere, customerId: { [Op.ne]: null } },
                    attributes: ['id', 'customerId'],
                }),
            ]);

            const customersReached = new Set(sharedCatalogueRows.map((c) => c.customerId)).size;
            const sharedCatalogueIds = sharedCatalogueRows.map((c) => c.id);

            let apptStaffFilter = {};
            if (!scope?.isSuperAdmin) {
                if (scope?.isAdminRole && scope?.storeId) {
                    const storeStaff = await StoreUser.findAll({
                        where: { storeId: scope.storeId },
                        attributes: ['userId'],
                        raw: true,
                    });
                    const staffIds = storeStaff.map(s => s.userId);
                    apptStaffFilter = { staffId: staffIds.length ? { [Op.in]: staffIds } : -1 };
                } else {
                    apptStaffFilter = { staffId: scope?.userId ?? -1 };
                }
            }

            let appointmentsBooked = 0;
            let completed = 0;
            if (sharedCatalogueIds.length) {
                [appointmentsBooked, completed] = await Promise.all([
                    Appointment.count({ where: { brandId, catalogueId: sharedCatalogueIds, ...apptStaffFilter } }),
                    Appointment.count({ where: { brandId, catalogueId: sharedCatalogueIds, status: 'completed', ...apptStaffFilter } }),
                ]);
            }

            const conversionRate = cataloguesShared > 0
                ? Math.round((appointmentsBooked / cataloguesShared) * 100)
                : 0;

            return { month: label, cataloguesShared, customersReached, appointmentsBooked, completed, conversionRate };
        })
    );

    const summary = monthly.reduce(
        (acc, m) => ({
            totalCataloguesShared: acc.totalCataloguesShared + m.cataloguesShared,
            totalCustomersReached: acc.totalCustomersReached + m.customersReached,
            totalAppointmentsBooked: acc.totalAppointmentsBooked + m.appointmentsBooked,
            totalCompleted: acc.totalCompleted + m.completed,
        }),
        { totalCataloguesShared: 0, totalCustomersReached: 0, totalAppointmentsBooked: 0, totalCompleted: 0 }
    );
    summary.conversionRate = summary.totalCataloguesShared > 0
        ? Math.round((summary.totalAppointmentsBooked / summary.totalCataloguesShared) * 100)
        : 0;

    return { monthly, summary };
}

// ─────────────────────────────────────────────────────────────────────────
// ✅ KPI REGISTRY
// ─────────────────────────────────────────────────────────────────────────
const KPI_REGISTRY = {
    'stores': getStoreKpis,
    'staff': getStaffKpis,
    'catalogue': getCatalogueKpis,
    'products': getProductKpis,
    'appointments': getAppointmentKpis,
    'integrations': getIntegrationKpis,
    'customers': getCustomerKpis,
    'roles': getRoleKpis,
    'appearance': getAppearanceKpis,
    'settings': getSettingsKpis,
    'payment & billing': getBillingKpis,
    'microsite & orders funnel': getMicrositeFunnelKpis,
    'microsite': getMicrositeFunnelKpis,
    'orders': getMicrositeFunnelKpis,
};

const DEFAULT_SUPERADMIN_MODULES = [
    'stores',
    'staff',
    'catalogue',
    'products',
    'appointments',
    'microsite & orders funnel',
    'integrations',
    'customers',
    'roles',
    'appearance',
    'settings',
    'payment & billing',
];

const DEFAULT_STORE_MODULES = [
    'catalogue',
    'products',
    'stores',
    'staff',
    'appointments',
    'microsite & orders funnel',
    'customers',
];

function getReadableModules(user) {
    // Super admin / ENS: brand ke saare modules (saare orders, appointments, stores...)
    if (user?.userType === 'ens' || user?.userType === 'super_admin') {
        return DEFAULT_SUPERADMIN_MODULES;
    }
    // Manager role only: store-level modules
    if (ADMIN_ROLES.includes(user?.userType)) {
        return DEFAULT_STORE_MODULES;
    }
    // Regular staff: apni store ka catalogue, products, shared links/orders,
    // aur apni appointments. Har KPI store-scoped hai (scope.storeId), store ke bahar ka data nahi.
    return ['catalogue', 'products', 'microsite & orders funnel', 'appointments', 'customers'];
}

export class AnalyticsService {
    // GET /analytics/dashboard?range=30d — Dashboard KPI cards + Leaderboard
    static async getDashboardKpis(user, dateQuery) {
        const brandId = user?.brandId;
        if (!brandId) {
            return { error: 'Brand ID is required (must be authenticated)', status: 400 };
        }

        const scope = await resolveUserScope(user);
        const readableModules = getReadableModules(user);
        const { start, end, label, prevStart, prevEnd } = resolveDateRange(dateQuery);

        if (readableModules.length === 0) {
            return {
                data: {
                    cards: [],
                    leaderboard: { topStoresByCatalogueShares: [], topStoresByAppointments: [] },
                    catalogueLinkViews: [],
                    range: label
                }
            };
        }

        const cards = await Promise.all(
            readableModules.map((moduleName) => KPI_REGISTRY[moduleName]({ brandId, scope, start, end }))
        );

        if (prevStart) {
            const prevCards = await Promise.all(
                readableModules.map((moduleName) => KPI_REGISTRY[moduleName]({ brandId, scope, start: prevStart, end: prevEnd }))
            );
            cards.forEach((card, i) => {
                const currentVal = card.kpis?.[0]?.value;
                const prevVal = prevCards[i]?.kpis?.[0]?.value;
                const trend = computeTrendPct(currentVal, prevVal);
                if (trend !== null && card.kpis?.[0]) card.kpis[0].trend = trend;
            });
        }

        const leaderboard = await getTopStoresLeaderboard({ brandId, scope, start, end });
        // Use provided page/limit, default to page 1 on initial dashboard load
        const catalogueLinkViews = await getCatalogueLinkViewDetails({
            brandId,
            scope,
            start,
            end,
            page: dateQuery?.page || 1,
            limit: dateQuery?.limit || 20
        });

        return {
            data: {
                cards,
                leaderboard,
                catalogueLinkViews,
                range: label
            }
        };
    }

    // GET /analytics/:moduleName?range=30d — Single module KPIs
    static async getModuleKpis(moduleName, user, dateQuery) {
        const brandId = user?.brandId;
        if (!brandId) {
            return { error: 'Brand ID is required (must be authenticated)', status: 400 };
        }

        const normalized = (moduleName || '').toLowerCase();
        if (!KPI_REGISTRY[normalized]) {
            return { error: `No analytics available for module '${moduleName}'`, status: 404 };
        }

        const scope = await resolveUserScope(user);
        const readableModules = getReadableModules(user);
        if (!scope.isSuperAdmin && !readableModules.includes(normalized)) {
            return { error: 'Access forbidden', status: 403 };
        }

        const { start, end, label, prevStart, prevEnd } = resolveDateRange(dateQuery);
        const card = await KPI_REGISTRY[normalized]({ brandId, scope, start, end });

        if (prevStart) {
            const prevCard = await KPI_REGISTRY[normalized]({ brandId, scope, start: prevStart, end: prevEnd });
            const trend = computeTrendPct(card.kpis?.[0]?.value, prevCard.kpis?.[0]?.value);
            if (trend !== null && card.kpis?.[0]) card.kpis[0].trend = trend;
        }

        return { data: { ...card, range: label } };
    }

    // GET /analytics/trends?months=6
    static async getCatalogueTrends(user, { months, from, to } = {}) {
        const brandId = user?.brandId;
        if (!brandId) {
            return { error: 'Brand ID is required (must be authenticated)', status: 400 };
        }

        const scope = await resolveUserScope(user);
        const readableModules = getReadableModules(user);
        if (!scope.isSuperAdmin && !readableModules.includes('catalogue')) {
            return { error: 'Access forbidden', status: 403 };
        }

        const data = await getCatalogueShareTrend({ brandId, scope, months, from, to });
        return { data };
    }

    // GET /api/analytics/store?range=today|week|30days|all
    // Role-based store analytics with user filtering
    static async getStoreAnalytics(user, { range = 'all' } = {}) {
        const brandId = user?.brandId;
        const storeId = user?.storeId;

        // console.log('[getStoreAnalytics] START - brandId:', brandId, 'storeId:', storeId);

        if (!brandId) {
            return { error: 'Brand ID is required. Please ensure you are logged in.', status: 400 };
        }

        const scope = await resolveUserScope(user);
        const dateRange = resolveDateRange({ range });
        const { start, end } = dateRange;

        // console.log('[getStoreAnalytics] scope:', scope);

        try {
            // Determine if user should see role-based or user-specific data
            const isRoleBasedView = scope.isSuperAdmin || scope.isAdminRole;
            const userId = scope.userId;

            // Build where clauses for user-specific filtering (if applicable)
            const getWhereClause = (baseWhere = {}) => {
                if (isRoleBasedView || !userId) {
                    return baseWhere;
                }
                return { ...baseWhere, createdBy: userId };
            };

            const getWhereClauseWithDate = (baseWhere = {}) => {
                const where = getWhereClause(baseWhere);
                return withDateRange(where, 'createdAt', start, end);
            };

            // 1. Total Catalogues Shared
            // For staff: Only their own catalogues that are shared
            const catalogueWhere = isRoleBasedView
                ? withDateRange({ brandId, storeId }, 'createdAt', start, end)
                : withDateRange({ brandId, storeId, createdBy: userId }, 'createdAt', start, end);

            const totalCataloguesShared = await Catalogue.count({
                where: { ...catalogueWhere, sharedAt: { [Op.ne]: null } }
            });

            // 2. Total Catalogue Link Views (filtered by catalogue creator for staff)
            let totalCatalogueViews = 0;
            if (isRoleBasedView) {
                // Admin/Manager: See all catalogue views in store
                const viewWhereWithDate = withDateRange({ brandId }, 'createdAt', start, end);
                totalCatalogueViews = await CatalogueLinkView.count({
                    where: viewWhereWithDate,
                    include: [
                        {
                            model: Catalogue,
                            as: 'catalogue',
                            where: { storeId },
                            required: true
                        }
                    ]
                });
            } else {
                // Regular staff: Only views of their own catalogues
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId, createdBy: userId },
                    attributes: ['id'],
                    raw: true
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                if (catalogueIds.length > 0) {
                    const viewWhereWithDate = withDateRange({}, 'createdAt', start, end);
                    totalCatalogueViews = await CatalogueLinkView.count({
                        where: {
                            ...viewWhereWithDate,
                            catalogueId: { [Op.in]: catalogueIds }
                        }
                    });
                }
            }

            // 3. Total Appointments Created
            // For staff: Only from their own catalogues
            let totalAppointments = 0;
            if (isRoleBasedView) {
                // Admin/SuperAdmin: See all appointments in store
                const appointmentWhere = getWhereClauseWithDate({ brandId, storeId });
                totalAppointments = await Appointment.count({
                    where: appointmentWhere
                });
            } else {
                // Regular staff: Only from their own catalogues
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId, createdBy: userId },
                    attributes: ['id'],
                    raw: true
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                if (catalogueIds.length > 0) {
                    const appointmentWhere = withDateRange(
                        { brandId, storeId, catalogueId: { [Op.in]: catalogueIds } },
                        'createdAt',
                        start,
                        end
                    );
                    totalAppointments = await Appointment.count({
                        where: appointmentWhere
                    });
                }
            }

            // 4. Total Orders Created
            // For staff: Only from their own catalogues
            let totalOrders = 0;
            if (isRoleBasedView) {
                // Admin/SuperAdmin: See all orders in store
                const orderWhere = getWhereClauseWithDate({ brandId, storeId });
                totalOrders = await Order.count({
                    where: orderWhere
                });
            } else {
                // Regular staff: Only from their own catalogues
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId, createdBy: userId },
                    attributes: ['id'],
                    raw: true
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                if (catalogueIds.length > 0) {
                    const orderWhere = withDateRange(
                        { brandId, storeId, catalogueId: { [Op.in]: catalogueIds } },
                        'createdAt',
                        start,
                        end
                    );
                    totalOrders = await Order.count({
                        where: orderWhere
                    });
                }
            }

            // 5. Total Customers Added (with user filtering if applicable)
            const customerWhere = getWhereClauseWithDate({ brandId, storeId });
            const totalCustomers = await Customer.count({
                where: customerWhere
            });

            // 6. Total Staff Count
            let totalStaff = 0;
            if (isRoleBasedView) {
                // Super Admin/Manager: Count all staff in this store
                totalStaff = await StoreUser.count({
                    where: { storeId, brandId }
                });
            } else {
                // Regular staff: Count only themselves = 1
                totalStaff = 1;
            }

            // 7. Total Cart Items (filtered through Cart with catalogueId)
            let totalCartItems = 0;
            if (isRoleBasedView) {
                // Admin/SuperAdmin: Get catalogue IDs in this store, then count cart items
                const storeCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId },
                    attributes: ['id'],
                    raw: true
                });
                const catalogueIds = storeCatalogues.map(c => c.id);
                if (catalogueIds.length > 0) {
                    const cartWhereWithDate = withDateRange({}, 'createdAt', start, end);
                    totalCartItems = await CartItem.count({
                        where: cartWhereWithDate,
                        include: [
                            {
                                model: Cart,
                                as: 'cart',
                                where: { catalogueId: { [Op.in]: catalogueIds } },
                                required: true
                            }
                        ]
                    });
                }
            } else {
                // Regular staff: Only from their own catalogue's products
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId, createdBy: userId },
                    attributes: ['id'],
                    raw: true
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                if (catalogueIds.length > 0) {
                    const catalogueProducts = await CatalogueProduct.findAll({
                        where: { catalogueId: { [Op.in]: catalogueIds } },
                        attributes: ['productId'],
                        raw: true
                    });
                    const productIds = catalogueProducts.map(cp => cp.productId);
                    if (productIds.length > 0) {
                        const cartWhereWithDate = withDateRange({}, 'createdAt', start, end);
                        totalCartItems = await CartItem.count({
                            where: cartWhereWithDate,
                            include: [
                                {
                                    model: ProductVariant,
                                    as: 'variant',
                                    where: { productId: { [Op.in]: productIds } },
                                    required: true
                                }
                            ]
                        });
                    }
                }
            }

            // 8. Total Wishlist Items (filtered by catalogueId)
            let totalWishlistItems = 0;
            if (isRoleBasedView) {
                // Admin/SuperAdmin: Get catalogue IDs in this store, then count wishlist items
                const storeCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId },
                    attributes: ['id'],
                    raw: true
                });
                const catalogueIds = storeCatalogues.map(c => c.id);
                if (catalogueIds.length > 0) {
                    const wishlistWhereWithDate = withDateRange(
                        { catalogueId: { [Op.in]: catalogueIds } },
                        'createdAt',
                        start,
                        end
                    );
                    totalWishlistItems = await WishlistItem.count({
                        where: wishlistWhereWithDate
                    });
                }
            } else {
                // Regular staff: Only from their own catalogue's products
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId, createdBy: userId },
                    attributes: ['id'],
                    raw: true
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                if (catalogueIds.length > 0) {
                    const catalogueProducts = await CatalogueProduct.findAll({
                        where: { catalogueId: { [Op.in]: catalogueIds } },
                        attributes: ['productId'],
                        raw: true
                    });
                    const productIds = catalogueProducts.map(cp => cp.productId);
                    if (productIds.length > 0) {
                        const wishlistWhereWithDate = withDateRange({}, 'createdAt', start, end);
                        totalWishlistItems = await WishlistItem.count({
                            where: wishlistWhereWithDate,
                            include: [
                                {
                                    model: ProductVariant,
                                    as: 'variant',
                                    where: { productId: { [Op.in]: productIds } },
                                    required: true
                                }
                            ]
                        });
                    }
                }
            }

            // 9. Total Products (filtered through StoreProduct relationship)
            const productWithDate = withDateRange({ brandId }, 'createdAt', start, end);
            const totalProducts = await Product.count({
                where: productWithDate,
                include: [
                    {
                        model: StoreProduct,
                        as: 'storeProducts',
                        where: { storeId },
                        required: true
                    }
                ]
            });

            // ── Status Breakdown for Appointments ────────────────────────────────
            // Only count: pending, completed, closed (exclude confirmed, rejected, cancelled)
            let appointmentsByStatus = {};
            const appointmentStatusesToShow = ['pending', 'completed', 'closed'];
            if (isRoleBasedView) {
                const appointmentWhere = getWhereClauseWithDate({
                    brandId,
                    storeId,
                    status: { [Op.in]: appointmentStatusesToShow }
                });
                const appointmentData = await Appointment.findAll({
                    where: appointmentWhere,
                    attributes: ['status', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
                    group: ['status'],
                    raw: true
                });
                appointmentData.forEach(item => {
                    appointmentsByStatus[item.status] = parseInt(item.count);
                });
            } else {
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId, createdBy: userId },
                    attributes: ['id'],
                    raw: true
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                if (catalogueIds.length > 0) {
                    const appointmentWhere = withDateRange(
                        {
                            brandId,
                            storeId,
                            catalogueId: { [Op.in]: catalogueIds },
                            status: { [Op.in]: appointmentStatusesToShow }
                        },
                        'createdAt',
                        start,
                        end
                    );
                    const appointmentData = await Appointment.findAll({
                        where: appointmentWhere,
                        attributes: ['status', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
                        group: ['status'],
                        raw: true
                    });
                    appointmentData.forEach(item => {
                        appointmentsByStatus[item.status] = parseInt(item.count);
                    });
                }
            }

            // ── Status Breakdown for Orders ────────────────────────────────
            let ordersByStatus = {};
            if (isRoleBasedView) {
                const orderWhere = getWhereClauseWithDate({ brandId, storeId });
                const orderData = await Order.findAll({
                    where: orderWhere,
                    attributes: ['status', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
                    group: ['status'],
                    raw: true
                });
                orderData.forEach(item => {
                    ordersByStatus[item.status || 'confirmed'] = parseInt(item.count);
                });
            } else {
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId, createdBy: userId },
                    attributes: ['id'],
                    raw: true
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                if (catalogueIds.length > 0) {
                    const orderWhere = withDateRange(
                        { brandId, storeId, catalogueId: { [Op.in]: catalogueIds } },
                        'createdAt',
                        start,
                        end
                    );
                    const orderData = await Order.findAll({
                        where: orderWhere,
                        attributes: ['status', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
                        group: ['status'],
                        raw: true
                    });
                    orderData.forEach(item => {
                        ordersByStatus[item.status || 'confirmed'] = parseInt(item.count);
                    });
                }
            }

            // ── User Type Breakdown for Staff ────────────────────────────────
            let staffByUserType = {};
            if (isRoleBasedView) {
                const staffData = await StoreUser.findAll({
                    where: { storeId, brandId },
                    attributes: ['userType', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
                    group: ['userType'],
                    raw: true
                });
                staffData.forEach(item => {
                    staffByUserType[item.userType] = parseInt(item.count);
                });
            } else {
                staffByUserType[scope.userType] = 1;
            }

            // ── Top Catalogues (most viewed) ────────────────────────────────
            let topCatalogues = [];
            if (isRoleBasedView) {
                const catalogueMetrics = await Catalogue.findAll({
                    where: { brandId, storeId },
                    attributes: [
                        'id',
                        'name',
                        [Sequelize.fn('COUNT', Sequelize.col('linkViews.id')), 'viewCount']
                    ],
                    include: [
                        {
                            model: CatalogueLinkView,
                            as: 'linkViews',
                            attributes: [],
                            required: false
                        }
                    ],
                    group: ['Catalogue.id'],
                    order: [[Sequelize.fn('COUNT', Sequelize.col('linkViews.id')), 'DESC']],
                    limit: 5,
                    subQuery: false,
                    raw: true
                });

                topCatalogues = catalogueMetrics.map(cat => ({
                    catalogueId: cat.id,
                    catalogueName: cat.name,
                    views: parseInt(cat.viewCount) || 0,
                    shares: 0 // Can be extended if needed
                }));
            } else {
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId, storeId, createdBy: userId },
                    attributes: [
                        'id',
                        'name',
                        [Sequelize.fn('COUNT', Sequelize.col('linkViews.id')), 'viewCount']
                    ],
                    include: [
                        {
                            model: CatalogueLinkView,
                            as: 'linkViews',
                            attributes: [],
                            required: false
                        }
                    ],
                    group: ['Catalogue.id'],
                    order: [[Sequelize.fn('COUNT', Sequelize.col('linkViews.id')), 'DESC']],
                    limit: 5,
                    subQuery: false,
                    raw: true
                });

                topCatalogues = staffCatalogues.map(cat => ({
                    catalogueId: cat.id,
                    catalogueName: cat.name,
                    views: parseInt(cat.viewCount) || 0,
                    shares: 0
                }));
            }

            // ── Build Module-based Response ────────────────────────────────
            const modules = [
                {
                    module: 'Catalogues',
                    kpis: [
                        {
                            key: 'totalCataloguesShared',
                            label: 'Total Catalogues Shared',
                            value: totalCataloguesShared
                        },
                        {
                            key: 'totalCatalogueViews',
                            label: 'Total Catalogue Views',
                            value: totalCatalogueViews
                        }
                    ],
                    topCatalogues
                },
                {
                    module: 'Appointments',
                    kpis: [
                        {
                            key: 'totalAppointments',
                            label: 'Total Appointments',
                            value: totalAppointments
                        },
                        ...(Object.entries(appointmentsByStatus).map(([status, count]) => ({
                            key: `appointmentStatus_${status}`,
                            label: status.charAt(0).toUpperCase() + status.slice(1),
                            value: count
                        })) || [])
                    ]
                },
                {
                    module: 'Orders',
                    kpis: [
                        {
                            key: 'totalOrders',
                            label: 'Total Orders',
                            value: totalOrders
                        },
                        ...(Object.entries(ordersByStatus).map(([status, count]) => ({
                            key: `orderStatus_${status}`,
                            label: status.charAt(0).toUpperCase() + status.slice(1),
                            value: count
                        })) || [])
                    ]
                },
                {
                    module: 'Staff',
                    kpis: [
                        {
                            key: 'totalStaff',
                            label: 'Total Staff',
                            value: totalStaff
                        },
                        ...(Object.entries(staffByUserType).map(([userType, count]) => ({
                            key: `staffType_${userType}`,
                            label: userType.replace(/_/g, ' '),
                            value: count
                        })) || [])
                    ]
                }
            ];

            return {
                data: {
                    dateRange: dateRange.label,
                    isRoleBasedView,
                    viewType: isRoleBasedView ? 'store-level' : 'user-specific',
                    modules,
                    analytics: {
                        totalCataloguesShared,
                        totalCatalogueViews,
                        totalAppointments,
                        totalOrders,
                        totalCustomers,
                        totalCartItems,
                        totalWishlistItems,
                        totalStaff,
                        totalProducts,
                    },
                    metadata: {
                        brandId,
                        storeId,
                        userId,  // Always show authenticated user ID
                        userRole: scope.userType,
                    }
                }
            };
        } catch (error) {
            // console.error('[getStoreAnalytics] ERROR:', error.message);
            // console.error('[getStoreAnalytics] STACK:', error.stack);
            // console.error('[getStoreAnalytics] FULL ERROR:', error);
            return {
                error: error.message || 'Failed to fetch store analytics. Please try again.',
                status: 500
            };
        }
    }
}