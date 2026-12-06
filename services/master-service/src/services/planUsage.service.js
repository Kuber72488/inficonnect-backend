import { Op } from 'sequelize';
import { Plan, PlanOrder, PlanUsage, PlanBrandOverride, Store, MicrositeHit, StoreUsageCounter, Catalogue } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { BillingTransactionService } from './billingTransaction.service.js';
import { SubscriptionLogService } from './subscriptionLog.service.js';

const CACHE_TTL = 60;

export class PlanUsageService {
    static async activatePlan({ planId, brandId, parentId, userId }) {
        const plan = await Plan.findOne({ where: { id: planId } });
        if (!plan) return { error: 'Plan not found', status: 404 };

        // Custom (private) plan is only for the brand it was created for
        if (plan.visibility === 'private' && Number(plan.targetBrandId) !== Number(brandId)) {
            return { error: 'This is a custom plan created for another brand and cannot be activated for this brand', status: 403 };
        }

        const override = await PlanBrandOverride.findOne({ where: { planId: plan.id, brandId } });
        const effectiveStore = (override?.store !== null && override?.store !== undefined) ? override.store : (plan.store ?? null);
        const effectiveUsage = (override?.usage !== null && override?.usage !== undefined) ? override.usage : (plan.usage ?? null);

        const startDate = new Date();
        const endDate = PlanUsageService._calcEndDate(startDate, plan.billingCycle);
        const activatedAt = new Date();
        const expiresAt = endDate;

        // Close every order of this brand that is still running, so only the
        // new order stays active (brand can have only one current plan).
        await PlanOrder.update(
            { deactivatedAt: startDate, updatedBy: userId },
            {
                where: {
                    brandId,
                    status: 'paid',
                    deactivatedAt: null,
                    [Op.or]: [{ endDate: null }, { endDate: { [Op.gt]: startDate } }],
                },
            },
        );

        // Order record — status 'paid' directly, no razorpayPaymentId/signature
        const order = await PlanOrder.create({
            brandId,
            parentId,
            planId: plan.id,
            planName: plan.name,
            planSlug: plan.slug,
            razorpayOrderId: `manual_${plan.id}_${brandId}_${Date.now()}`, // unique, no real gateway order
            amount: plan.price,
            currency: plan.currency || 'INR',
            billingCycle: plan.billingCycle,
            status: 'paid',
            startDate,
            endDate,
            activatedAt,
            expiresAt,
            createdBy: userId,
            updatedBy: userId,
        });

        // Reset/(re)create usage tracker for this brand against the new plan
        const [usage] = await PlanUsage.findOrCreate({
            where: { brandId },
            defaults: {
                brandId,
                parentId,
                planId: plan.id,
                planOrderId: order.id,
                storeLimit: effectiveStore,
                storeUsed: 0,
                usageLimit: effectiveUsage,
                usageUsed: 0,
                startDate,
                endDate,
                status: 'active',
                createdBy: userId,
                updatedBy: userId,
            },
        });

        // If a record already existed for this brand (plan change/renewal), reset it
        if (usage.planId !== plan.id || usage.planOrderId !== order.id) {
            await usage.update({
                planId: plan.id,
                planOrderId: order.id,
                storeLimit: effectiveStore,
                storeUsed: 0,
                usageLimit: effectiveUsage,
                usageUsed: 0,
                startDate,
                endDate,
                status: 'active',
                updatedBy: userId,
            });
        }

        await PlanUsageService._invalidateCache(brandId);

        // ── Billing log: subscription charge for this activation ────────
        // Payment & Billing screen ke transactions table isi se bharti hai.
        await BillingTransactionService.createTransaction({
            brandId,
            category: 'plan_subscription',
            direction: 'credit',
            description: `Subscription — ${plan.name}`,
            amount: plan.price,
            currency: plan.currency || 'INR',
            status: 'success',
            method: 'Manual',
            planOrderId: order.id,
            meta: { planId: plan.id, planName: plan.name, billingCycle: plan.billingCycle },
            userId,
        });

        // ── Subscription Activity Logs ────────────────────────────────────────
        // Determine if this is a new subscription, renewal, upgrade or downgrade.
        // usage.planId was compared against plan.id BEFORE the update above:
        //   - usage.planOrderId === order.id  → brand new record (findOrCreate just created it)
        //   - usage existed but planId changed → plan change (upgrade or downgrade)
        //   - usage existed, same planId       → renewal
        const isNewSubscription = !usage._previousDataValues?.planId; // findOrCreate created it
        const previousPlanId = usage._previousDataValues?.planId;
        const isSamePlan = previousPlanId && previousPlanId === plan.id;

        let secondAction = 'SUBSCRIPTION_CREATED';
        if (!isNewSubscription && previousPlanId) {
            if (isSamePlan) {
                secondAction = 'SUBSCRIPTION_RENEWED';
            } else {
                const previousPlan = await Plan.findOne({ where: { id: previousPlanId }, attributes: ['price'] });
                const prevPrice = previousPlan ? Number(previousPlan.price) : 0;
                secondAction = Number(plan.price) >= prevPrice ? 'PLAN_UPGRADED' : 'PLAN_DOWNGRADED';
            }
        }

        const idempotencyPrefix = `manual_${order.id}`;
        await SubscriptionLogService.logMany([
            {
                brandId,
                planId: plan.id,
                planOrderId: order.id,
                planUsageId: usage.id,
                action: 'PLAN_PURCHASED',
                status: 'success',
                amount: plan.price,
                currency: plan.currency || 'INR',
                meta: { planName: plan.name, billingCycle: plan.billingCycle },
                idempotencyKey: `${idempotencyPrefix}:PLAN_PURCHASED`,
            },
            {
                brandId,
                planId: plan.id,
                planOrderId: order.id,
                planUsageId: usage.id,
                action: secondAction,
                status: 'success',
                amount: plan.price,
                currency: plan.currency || 'INR',
                meta: { planName: plan.name, billingCycle: plan.billingCycle },
                idempotencyKey: `${idempotencyPrefix}:${secondAction}`,
            },
            {
                brandId,
                planId: plan.id,
                planOrderId: order.id,
                planUsageId: usage.id,
                action: 'SUBSCRIPTION_ACTIVATED',
                status: 'success',
                amount: plan.price,
                currency: plan.currency || 'INR',
                meta: { planName: plan.name, billingCycle: plan.billingCycle },
                idempotencyKey: `${idempotencyPrefix}:SUBSCRIPTION_ACTIVATED`,
            },
        ], userId);

        return { data: { order, usage } };
    }

    // ── Get current usage snapshot for a brand ─────────────────────────
    // storeUsed only increments from consumeStore(). Drift can occur if stores created before
    // plan activation or via bulk import. We sync with actual Store count every time (self-healing).
    // usageUsed now tracks CATALOGUE COUNT (not microsite hits). We sync with actual Catalogue count
    // so "Usage Limit" always reflects actual catalogue creation.
    static async getUsage(brandId) {
        const usage = await PlanUsage.findOne({
            where: { brandId },
            include: [
                { model: Plan, as: 'plan' },
                { model: PlanOrder, as: 'order', attributes: ['id', 'activatedAt', 'expiresAt', 'deactivatedAt'] }
            ],
        });
        if (!usage) return { error: 'No active plan usage found for this brand', status: 404 };

        const actualStoreCount = await Store.count({ where: { brandId } });
        if (actualStoreCount !== usage.storeUsed) {
            usage.storeUsed = actualStoreCount;
            await usage.save();
        }

        const actualCatalogueCount = await Catalogue.count({ where: { brandId } });
        if (actualCatalogueCount !== usage.usageUsed) {
            usage.usageUsed = actualCatalogueCount;
            await usage.save();
        }

        return { data: usage };
    }

    // DEACTIVATE a brand's currently active plan (admin action)
    // Plan row not deleted — status set to 'cancelled' to maintain audit trail. New store creation
    // and microsite usage are both blocked (canCreateStore/canUseMicrosite check status).
    static async deactivatePlan(brandId, userId) {
        const usage = await PlanUsage.findOne({
            where: { brandId },
            include: [{ model: Plan, as: 'plan' }],
        });
        if (!usage) return { error: 'No active plan found for this brand', status: 404 };

        if (usage.status === 'cancelled') {
            return { error: 'Plan is already deactivated', status: 400 };
        }

        const planName = usage.plan?.name || 'Plan';

        const order = await PlanOrder.findOne({ where: { id: usage.planOrderId } });
        if (order && !order.deactivatedAt) {
            order.deactivatedAt = new Date();
            await order.save();
        }

        usage.status = 'cancelled';
        usage.updatedBy = userId || usage.updatedBy;
        await usage.save();

        await PlanUsageService._invalidateCache(brandId);

        // ── Billing log: cancellation event — shows up in the transactions
        // table (amount 0, status 'cancelled') so ENS/brand can see exactly
        // when + why the plan stopped, right alongside payment history.
        await BillingTransactionService.createTransaction({
            brandId,
            category: 'plan_cancellation',
            direction: 'debit',
            description: `Plan deactivated — ${planName}`,
            amount: 0,
            status: 'cancelled',
            method: 'Manual',
            planOrderId: usage.planOrderId,
            meta: { planId: usage.planId, planName },
            userId,
        });

        // ── Subscription Activity Log ─────────────────────────────────────────
        await SubscriptionLogService.log({
            brandId,
            planId: usage.planId,
            planOrderId: usage.planOrderId,
            planUsageId: usage.id,
            action: 'SUBSCRIPTION_CANCELLED',
            status: 'cancelled',
            amount: 0,
            meta: { planName },
            idempotencyKey: `manual_${usage.planOrderId}:SUBSCRIPTION_CANCELLED`,
            userId,
        });

        return { data: usage };
    }

    // ── STORE CHECK: call this BEFORE creating a store ─────────────────
    // Returns { allowed: boolean, remaining, error? }
    static async canCreateStore(brandId) {
        const usage = await PlanUsage.findOne({ where: { brandId } });
        if (!usage) return { allowed: false, error: 'No active plan for this brand', status: 403 };

        // Plan cancelled/expired/exhausted — no new stores allowed regardless of remaining limit
        if (usage.status !== 'active') {
            return { allowed: false, error: `Plan is ${usage.status}. Please activate a plan to create stores.`, status: 403 };
        }

        // null limit = unlimited
        if (usage.storeLimit === null || usage.storeLimit === undefined) {
            return { allowed: true, remaining: null };
        }

        // storeUsed counter can drift (stores created before plan activation). For accurate limit-check,
        // get live count from Store table, don't rely solely on counter.
        const actualStoreCount = await Store.count({ where: { brandId } });
        const remaining = usage.storeLimit - actualStoreCount;
        if (remaining <= 0) {
            return { allowed: false, remaining: 0, error: 'Store limit reached for current plan', status: 403 };
        }
        return { allowed: true, remaining };
    }

    // ── STORE CONSUME: call this AFTER a store is successfully created ─
    static async consumeStore(brandId, userId) {
        const usage = await PlanUsage.findOne({ where: { brandId } });
        if (!usage) return { error: 'No active plan for this brand', status: 403 };

        if (usage.storeLimit !== null && usage.storeLimit !== undefined) {
            if (usage.storeUsed >= usage.storeLimit) {
                return { error: 'Store limit reached for current plan', status: 403 };
            }
        }

        usage.storeUsed += 1;
        usage.updatedBy = userId || usage.updatedBy;
        await usage.save();

        await PlanUsageService._invalidateCache(brandId);
        return { data: usage };
    }

    // ── STORE RELEASE: call this when a store is deleted (frees a slot) ─
    static async releaseStore(brandId) {
        const usage = await PlanUsage.findOne({ where: { brandId } });
        if (!usage) return { error: 'No active plan for this brand', status: 403 };

        usage.storeUsed = Math.max(0, usage.storeUsed - 1);
        await usage.save();

        await PlanUsageService._invalidateCache(brandId);
        return { data: usage };
    }

    // CATALOGUE CHECK: call before creating a catalogue
    // "Usage Limit" now governs CATALOGUE COUNT (not microsite hits) — the admin-set value
    // is the limit for catalogues. Same pattern as canCreateStore: check live DB count, not counter blindly.
    static async canCreateCatalogue(brandId) {
        const usage = await PlanUsage.findOne({ where: { brandId } });
        if (!usage) return { allowed: false, error: 'No active plan for this brand', status: 403 };

        if (usage.status !== 'active') {
            return { allowed: false, error: `Plan is ${usage.status}. Please activate a plan to create catalogues.`, status: 403 };
        }

        // null limit = unlimited
        if (usage.usageLimit === null || usage.usageLimit === undefined) {
            return { allowed: true, remaining: null };
        }

        const actualCatalogueCount = await Catalogue.count({ where: { brandId } });
        const remaining = usage.usageLimit - actualCatalogueCount;
        if (remaining <= 0) {
            return { allowed: false, remaining: 0, error: 'Usage limit reached for current plan', status: 403 };
        }
        return { allowed: true, remaining };
    }

    // ── CATALOGUE CONSUME: call this AFTER a catalogue is successfully
    // created ─────────────────────────────────────────────────────────
    static async consumeCatalogue(brandId, userId) {
        const usage = await PlanUsage.findOne({ where: { brandId } });
        if (!usage) return { error: 'No active plan for this brand', status: 403 };

        if (usage.usageLimit !== null && usage.usageLimit !== undefined) {
            if (usage.usageUsed >= usage.usageLimit) {
                return { error: 'Usage limit reached for current plan', status: 403 };
            }
        }

        usage.usageUsed += 1;
        if (usage.usageLimit !== null && usage.usageUsed >= usage.usageLimit) {
            usage.status = 'exhausted';
        }
        usage.updatedBy = userId || usage.updatedBy;
        await usage.save();

        await PlanUsageService._invalidateCache(brandId);
        return { data: usage };
    }

    // ── CATALOGUE RELEASE: call this when a catalogue is deleted (frees a
    // slot) ──────────────────────────────────────────────────────────────
    static async releaseCatalogue(brandId) {
        const usage = await PlanUsage.findOne({ where: { brandId } });
        if (!usage) return { error: 'No active plan for this brand', status: 403 };

        usage.usageUsed = Math.max(0, usage.usageUsed - 1);
        if (usage.status === 'exhausted') usage.status = 'active';
        await usage.save();

        await PlanUsageService._invalidateCache(brandId);
        return { data: usage };
    }

    // MICROSITE VISIT CHECK
    // Microsite visits no longer governed by plan "Usage Limit" (now for catalogue creation).
    // Always allowed if plan is active.
    static async canUseMicrosite(brandId) {
        const usage = await PlanUsage.findOne({ where: { brandId } });
        if (!usage) return { allowed: false, error: 'No active plan for this brand', status: 403 };
        if (usage.status !== 'active' && usage.status !== 'exhausted') {
            return { allowed: false, error: `Plan is ${usage.status}.`, status: 403 };
        }
        return { allowed: true, remaining: null };
    }

    // MICROSITE VISIT LOG: call on every microsite click/visit
    // For audit trail / per-store breakdown — inserts MicrositeHit LOG row and increments
    // StoreUsageCounter (per-store fast aggregate). No longer touches PlanUsage.usageUsed / "Usage Limit"
    // (now only incremented by consumeCatalogue). This keeps "Microsite Usage by Store" views working
    // without conflicting with catalogue limits.
    static async trackMicrositeUsage(brandId, { storeId, ip, userAgent, referrer, path } = {}) {
        const usage = await PlanUsage.findOne({ where: { brandId } });
        if (!usage) return { error: 'No active plan for this brand', status: 403 };

        let storeHitCount = null;

        // Per-store log + counter only if storeId provided (no tracking if store unknown to caller)
        if (storeId) {
            await MicrositeHit.create({
                brandId,
                storeId,
                planUsageId: usage.id,
                ip: ip || null,
                userAgent: userAgent || null,
                referrer: referrer || null,
                path: path || null,
            });

            const [counter] = await StoreUsageCounter.findOrCreate({
                where: { brandId, storeId },
                defaults: { brandId, storeId, hitCount: 0 },
            });
            counter.hitCount += 1;
            counter.lastHitAt = new Date();
            await counter.save();

            storeHitCount = counter.hitCount;
        }

        return {
            data: {
                storeId: storeId || null,
                storeHitCount,
            },
        };
    }

    // MICROSITE BREAKDOWN: per-store hit totals for a brand
    // For dashboard — shows which microsite (store) got hit most. Reads from fast aggregate table
    // (StoreUsageCounter) with Store name/code join.
    static async getMicrositeBreakdown(brandId) {
        const rows = await StoreUsageCounter.findAll({
            where: { brandId },
            include: [{ model: Store, as: 'store', attributes: ['id', 'storeCode', 'storeEmail', 'storeDetails'] }],
            order: [['hitCount', 'DESC']],
        });

        return {
            data: rows.map((r) => ({
                storeId: r.storeId,
                storeCode: r.store?.storeCode || null,
                storeName: r.store?.storeDetails?.name || r.store?.storeEmail || null,
                hitCount: r.hitCount,
                lastHitAt: r.lastHitAt,
            })),
        };
    }

    // ── MICROSITE LOGS: raw hit log, paginated ──────────────────────────
    // Audit-trail view — optionally filtered by storeId / date range.
    static async getMicrositeLogs(brandId, { storeId, from, to, page = 1, limit = 20 } = {}) {
        const where = { brandId };
        if (storeId) where.storeId = storeId;
        if (from || to) {
            where.createdAt = {};
            if (from) where.createdAt[Op.gte] = new Date(from);
            if (to) where.createdAt[Op.lte] = new Date(to);
        }

        const offset = (Math.max(1, page) - 1) * limit;
        const { rows, count } = await MicrositeHit.findAndCountAll({
            where,
            order: [['createdAt', 'DESC']],
            limit,
            offset,
        });

        return {
            data: rows,
            pagination: { page: Number(page), limit: Number(limit), total: count, totalPages: Math.ceil(count / limit) },
        };
    }

    // ── helpers ──────────────────────────────────────────────────────────
    static async _invalidateCache(brandId) {
        const redisClient = await getRedisClient();
        await redisClient.del(`planUsage:check:${brandId}`);
    }

    static _calcEndDate(startDate, billingCycle) {
        const end = new Date(startDate);
        switch (billingCycle) {
            case 'monthly': end.setMonth(end.getMonth() + 1); break;
            case 'quarterly': end.setMonth(end.getMonth() + 3); break;
            case 'yearly': end.setFullYear(end.getFullYear() + 1); break;
            case 'one_time': return null;
            default: end.setMonth(end.getMonth() + 1);
        }
        return end;
    }
}