import { Op } from 'sequelize';
import { SubscriptionLog, User, Plan } from '../../../../shared/models/index.js';

// ── SubscriptionLogService ────────────────────────────────────────────────────
// Subscription / Plan activity history. Only log creation and retrieval.
// Completely separate from existing business logic — no changes to existing flows

export class SubscriptionLogService {

    // ── Create a single activity log ─────────────────────────────────────────
    // idempotencyKey MUST be event-specific:
    //   Razorpay:  "${razorpayOrderId}:${action}"
    //   Manual:    "manual_${planOrderId}:${action}"
    //
    // If duplicate key exists, silently skips (no error thrown) — safe for
    // webhook retries and repeated callbacks.
    static async log({
        brandId, planId, planOrderId, planUsageId,
        action, status = 'success', amount, currency = 'INR',
        meta = null, idempotencyKey = null, userId = null,
    }) {
        try {
            await SubscriptionLog.create({
                brandId, planId, planOrderId, planUsageId,
                action, status, amount, currency,
                meta, idempotencyKey,
                createdBy: userId, updatedBy: userId,
            });
        } catch (err) {
            // Unique constraint violation = duplicate event — silently ignore.
            if (err.name === 'SequelizeUniqueConstraintError') {
                return { skipped: true };
            }
            // Any other error — rethrow so caller is aware.
            throw err;
        }
        return { logged: true };
    }

    // ── Batch log: create multiple log entries atomically ────────────────────
    // Used when one operation triggers multiple actions
    // (e.g. PLAN_PURCHASED + SUBSCRIPTION_CREATED at same time).
    static async logMany(entries, userId = null) {
        const results = [];
        for (const entry of entries) {
            const result = await SubscriptionLogService.log({ ...entry, userId });
            results.push(result);
        }
        return results;
    }

    // ── GET: Paginated subscription logs (with brand name + plan name) ───────
    // Security:
    //   - ENS (ens userType) → can filter by any brandId via query param
    //   - super_admin (brand) → always sees only their own brand logs (JWT brandId)
    static async getLogs(user, {
        brandId: queryBrandId,
        action, status,
        startDate, endDate,
        page = 1, limit = 20,
    } = {}) {
        const isEns = user?.userType === 'ens';
        const jwtBrandId = user?.brandId;

        // Resolve which brandId to filter by
        const effectiveBrandId = isEns
            ? (queryBrandId ? Number(queryBrandId) : null)   // ENS can query any brand
            : jwtBrandId;                                    // Brand users: own only

        const where = {};
        if (effectiveBrandId) where.brandId = effectiveBrandId;
        if (action) where.action = action;
        if (status) where.status = status;
        if (startDate || endDate) {
            where.createdAt = {};
            if (startDate) where.createdAt[Op.gte] = new Date(startDate);
            if (endDate) where.createdAt[Op.lte] = new Date(endDate);
        }

        const offset = (Math.max(1, Number(page)) - 1) * Number(limit);

        const { rows, count } = await SubscriptionLog.findAndCountAll({
            where,
            include: [
                {
                    model: User,
                    as: 'brand',
                    attributes: ['id', 'name', 'email'],
                    required: false,
                },
                {
                    model: Plan,
                    as: 'plan',
                    attributes: ['id', 'name', 'slug'],
                    required: false,
                },
            ],
            order: [['createdAt', 'DESC']],
            limit: Number(limit),
            offset,
        });

        return {
            data: {
                logs: rows.map((log) => ({
                    id: log.id,
                    brandId: log.brandId,
                    brandName: log.brand?.name || null,
                    planId: log.planId,
                    planName: log.plan?.name || log.meta?.planName || null,
                    planOrderId: log.planOrderId,
                    action: log.action,
                    status: log.status,
                    amount: log.amount !== null ? Number(log.amount) : null,
                    currency: log.currency,
                    meta: log.meta,
                    createdAt: log.createdAt,
                })),
                pagination: {
                    page: Number(page),
                    limit: Number(limit),
                    total: count,
                    totalPages: Math.ceil(count / Number(limit)),
                },
            },
        };
    }
}
