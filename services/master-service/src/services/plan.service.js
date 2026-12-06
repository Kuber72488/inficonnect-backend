import { Plan, PlanBrandOverride, PlanUsage, PlanOrder, User, sequelize } from '../../../../shared/models/index.js';
import { Op } from 'sequelize';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';

const CACHE_TTL = 300;

const OVERRIDABLE_FIELDS = [
    'name', 'price', 'currency', 'billingCycle',
    'features', 'store', 'usage', 'recommended',
];

// ── Plan types ─────────────────────────────────────────────────────────
// planType is free text — no fixed list. Only CUSTOM is special:
// CUSTOM = private plan for a specific brand (requires planName + brandId).
// All other types are public and use their type name. CUSTOM comparison is case-insensitive.
const CUSTOM_PLAN_TYPE = 'CUSTOM';

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';
const isCustomType = (t) => !isBlank(t) && String(t).trim().toUpperCase() === CUSTOM_PLAN_TYPE;

function slugify(value) {
    return String(value).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Custom plan's target brand must be valid — same rules as brand listing:
// user must be under ENS (parentId) and not be ENS itself
async function validateCustomPlanBrand(targetBrandId, ownerId) {
    if (isBlank(targetBrandId)) return 'brandId is required for custom plans';

    const id = Number(targetBrandId);
    if (!Number.isInteger(id) || id <= 0) return 'brandId must be a valid positive integer';

    const brand = await User.findOne({
        where: { id, parentId: ownerId, userType: { [Op.ne]: 'ens' } },
        attributes: ['id'],
    });
    if (!brand) return 'Invalid brandId: brand not found';

    return null;
}

function formatPlanPrice(p) {
    if (!p) return p;
    if (Array.isArray(p)) return p.map(formatPlanPrice);
    const obj = p.toJSON ? p.toJSON() : { ...p };
    if (obj.price !== undefined && obj.price !== null) {
        const num = Number(obj.price);
        if (!isNaN(num)) obj.price = num;
    }
    return obj;
}

function mergeOverride(plan, override) {
    const merged = plan.toJSON ? plan.toJSON() : { ...plan };
    if (merged.price !== undefined && merged.price !== null) {
        const num = Number(merged.price);
        if (!isNaN(num)) merged.price = num;
    }
    if (!override) return merged;
    OVERRIDABLE_FIELDS.forEach((f) => {
        if (override[f] !== null && override[f] !== undefined) {
            merged[f] = override[f];
        }
    });
    if (merged.price !== undefined && merged.price !== null) {
        const num = Number(merged.price);
        if (!isNaN(num)) merged.price = num;
    }
    merged._hasBrandOverride = true;
    return merged;
}

function validatePlanPrice(price, isRequired = true) {
    if (price === undefined || price === null || price === '') {
        if (isRequired) return 'Price is required';
        return null;
    }

    const num = Number(price);
    if (isNaN(num)) {
        return 'Price must be a valid number';
    }
    if (num < 0) {
        return 'Price cannot be negative';
    }

    // DECIMAL(10, 2) database limit: max 99,999,999.99 (8 integer digits + 2 decimal)
    if (num > 99999999.99) {
        return 'Price limit exceeded. Maximum allowed price is 99,999,999.99';
    }

    return null;
}

function normalizePriceForDb(price) {
    if (price === undefined || price === null) return price;
    const num = Number(price);
    if (isNaN(num)) return price;
    return Math.round(num * 100) / 100;
}

function validatePlanFeatures(features, isRequired = true) {
    if (features === undefined || features === null) {
        if (isRequired) return 'At least one feature is required';
        return null;
    }

    if (!Array.isArray(features)) {
        return 'Features must be an array';
    }

    if (features.length === 0) {
        return 'At least one feature is required';
    }

    const hasValidFeature = features.some((f) => {
        if (!f) return false;
        if (typeof f === 'string') return f.trim().length > 0;
        if (typeof f === 'object') {
            const title = f.title ?? f.name ?? f.feature ?? f.text;
            return typeof title === 'string' && title.trim().length > 0;
        }
        return false;
    });

    if (!hasValidFeature) {
        return 'At least one feature with a valid title is required';
    }

    return null;
}

export class PlanService {

    // ── GET ALL plans ──────────────────────────────────────────────────
    // Default: saare plans (har type — standard + custom, har brand ke).
    // brandId diya ho to purana optional filter (plan owner) lagta hai.
    static async getAll(brandId) {
        const cacheKey = brandId ? `plans:${brandId}` : 'plans:all';
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT (Redis)' : '❌ MISS (DB)');
        if (cached) return formatPlanPrice(JSON.parse(cached));

        const plans = await Plan.findAll({ where: brandId ? { brandId } : {} });
        const formatted = formatPlanPrice(plans);
        if (plans.length) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(formatted));
        return formatted;
    }
    // ── GET ALL plans for landing page (public only) ─────────────────────
    static async getAllforlanding(brandId) {
        const cacheKey = `plans:landing`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT (Redis)' : '❌ MISS (DB)');
        if (cached) return formatPlanPrice(JSON.parse(cached));

        // Landing page shows only public plans — private plans shown only to their specific brand in dashboard
        const plans = await Plan.findAll({
            where: { visibility: 'public' },
            order: [['createdAt', 'DESC']],
        });
        const formatted = formatPlanPrice(plans);
        if (plans.length) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(formatted));
        return formatted;
    }

    // ── GET plans visible to a specific brand (public + their own private) ─
    // Merges overrides — if any field has been overridden for this brand, that final value is shown
    static async getAvailableForBrand(targetBrandId) {
        const { Op } = await import('sequelize');
        const plans = await Plan.findAll({
            where: {
                [Op.or]: [
                    { visibility: 'public' },
                    { visibility: 'private', targetBrandId },
                ],
            },
            order: [['createdAt', 'DESC']],
        });

        if (!plans.length) return plans;

        const overrides = await PlanBrandOverride.findAll({
            where: { planId: plans.map(p => p.id), brandId: targetBrandId },
        });
        const overrideByPlanId = new Map(overrides.map(o => [o.planId, o]));

        // Ye brand abhi kaunse plan pe active hai — taaki UI "Currently Active"
        // dikha sake us plan pe, aur baaki pe "Purchase" button.
        const activeUsage = await PlanUsage.findOne({ where: { brandId: targetBrandId, status: 'active' } });

        // Fetch subscription dates for all plans
        const planOrders = await PlanOrder.findAll({
            where: {
                planId: plans.map(p => p.id),
                brandId: targetBrandId,
                status: 'paid'
            },
            attributes: ['planId', 'activatedAt', 'expiresAt', 'deactivatedAt', 'createdAt'],
        });
        const latestOrderByPlanId = new Map();
        for (const order of planOrders) {
            if (!latestOrderByPlanId.has(order.planId) || order.createdAt > latestOrderByPlanId.get(order.planId).createdAt) {
                latestOrderByPlanId.set(order.planId, order);
            }
        }

        return plans.map(p => {
            const merged = mergeOverride(p, overrideByPlanId.get(p.id));
            merged._isActiveForBrand = !!(activeUsage && activeUsage.planId === p.id);
            const formatted = formatPlanPrice(merged);

            // Add subscription dates if available
            const latestOrder = latestOrderByPlanId.get(p.id);
            if (latestOrder) {
                formatted.activatedAt = latestOrder.activatedAt;
                formatted.expiresAt = latestOrder.expiresAt;
                formatted.deactivatedAt = latestOrder.deactivatedAt;
            }

            return formatted;
        });
    }

    // ── GET single plan, merged with a specific brand's override ───────
    static async getForBrand(id, targetBrandId) {
        const plan = await Plan.findOne({ where: { id } });
        if (!plan) return null;
        if (!targetBrandId) return formatPlanPrice(plan);

        const override = await PlanBrandOverride.findOne({ where: { planId: id, brandId: targetBrandId } });
        return formatPlanPrice(mergeOverride(plan, override));
    }

    // ── GET SINGLE plan ────────────────────────────────────────────────
    // forBrandId diya hai to us brand ka override merge karke bhejta hai
    // (edit form me brand select karke khola gaya plan iske through aata hai)
    static async getById(id, brandId, forBrandId) {
        if (forBrandId) {
            const plan = await Plan.findOne({ where: { id, brandId } });
            if (!plan) return { error: 'Plan not found', status: 404 };

            // Validate forBrandId - must be a valid brand
            const targetBrand = await User.findOne({ where: { id: Number(forBrandId), parentId: 1, userType: { [Op.ne]: 'ens' } } });
            if (!targetBrand) return { error: 'Target brand not found', status: 404 };

            const override = await PlanBrandOverride.findOne({ where: { planId: id, brandId: Number(forBrandId) } });
            const formatted = formatPlanPrice(mergeOverride(plan, override));

            // Add subscription dates if available
            const latestOrder = await PlanOrder.findOne({
                where: { planId: id, brandId: Number(forBrandId), status: 'paid' },
                attributes: ['activatedAt', 'expiresAt', 'deactivatedAt'],
                order: [['createdAt', 'DESC']],
            });

            if (latestOrder) {
                formatted.activatedAt = latestOrder.activatedAt;
                formatted.expiresAt = latestOrder.expiresAt;
                formatted.deactivatedAt = latestOrder.deactivatedAt;
            }

            return formatted;
        }

        const cacheKey = `plan:${brandId}:${id}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT (Redis)' : '❌ MISS (DB)');
        if (cached) return formatPlanPrice(JSON.parse(cached));

        const plan = await Plan.findOne({ where: { id, brandId } });
        if (!plan) return { error: 'Plan not found', status: 404 };
        const formatted = formatPlanPrice(plan);
        if (plan) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(formatted));
        return formatted;
    }

    // ── CREATE plan ────────────────────────────────────────────────────
    // Body accepts both new keys (planType / planName / brandId) and legacy keys (type / name / targetBrandId)
    // CUSTOM   → planName + brandId required, plan is private (for that brand only)
    // Other types → name = planType, brandId not needed, plan is public
    static async create(brandId, parentId, body, userId) {
        const priceError = validatePlanPrice(body.price, true);
        if (priceError) return { error: priceError, status: 400 };

        const featuresError = validatePlanFeatures(body.features, true);
        if (featuresError) return { error: featuresError, status: 400 };

        // if (isBlank(body.currency)) return { error: 'Currency is required', status: 400 };
        // if (isBlank(body.billingCycle)) return { error: 'Billing cycle is required', status: 400 };

        const rawType = body.planType ?? body.type;
        if (isBlank(rawType)) return { error: 'planType is required', status: 400 };
        const type = String(rawType).trim();

        let name;
        let targetBrandId = null;
        if (isCustomType(type)) {
            const rawName = body.planName ?? body.name;
            if (isBlank(rawName)) return { error: 'planName is required for custom plans', status: 400 };
            name = String(rawName).trim();

            const rawTarget = !isBlank(body.targetBrandId) ? body.targetBrandId : body.brandId;
            const brandError = await validateCustomPlanBrand(rawTarget, brandId);
            if (brandError) return { error: brandError, status: 400 };
            targetBrandId = Number(rawTarget);
        } else {
            name = type;
        }
        const visibility = targetBrandId ? 'private' : 'public';
        const slug = !isBlank(body.slug) ? String(body.slug).trim() : slugify(name);

        // Check uniqueness by slug or name (case-insensitive) within same brand
        const existing = await Plan.findOne({
            where: {
                brandId,
                [Op.or]: [
                    { slug },
                    sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), Op.eq, name.toLowerCase())
                ]
            }
        });
        if (existing) return { error: 'A plan with this name already exists for this brand', status: 409 };

        // features must be an array of { title, enabled }
        const features = body.features;

        const plan = await Plan.create({
            brandId,
            parentId,
            targetBrandId,
            visibility,
            name,
            slug,
            type,
            price: body.price,
            currency: body.currency || 'INR',
            billingCycle: body.billingCycle || 'monthly',
            features,
            store: body.store !== undefined ? body.store : null,
            usage: body.usage !== undefined ? body.usage : null,
            recommended: body.recommended || false,
            createdBy: userId,
            updatedBy: userId,
        });

        await PlanService._invalidateListCache(brandId);

        return { data: formatPlanPrice(plan) };
    }

    // ── Update rules for planType / planName / brandId ─────────────
    // Populates updates object with type/name/targetBrandId/visibility. Returns { error, status } on error, null otherwise
    static async _applyTypeRulesForUpdate(plan, body, ownerId, updates) {
        const typeGiven = !isBlank(body.planType ?? body.type);
        const rawType = typeGiven ? String(body.planType ?? body.type).trim() : null;

        const nameGiven = body.planName !== undefined || body.name !== undefined;
        const rawName = body.planName ?? body.name;

        // Frontend may send back full plan object where `brandId` = plan owner (ENS) — do not treat as target brand
        const brandIdAsTarget = !isBlank(body.brandId) && Number(body.brandId) !== Number(plan.brandId);
        const targetGiven = body.targetBrandId !== undefined || brandIdAsTarget;
        const rawTarget = body.targetBrandId !== undefined ? body.targetBrandId : body.brandId;

        const effectiveType = typeGiven ? rawType : plan.type;

        // Purane plans jinka type set nahi hai — unpe purana behaviour hi
        // chalega jab tak naya planType na bheja jaye.
        if (isBlank(effectiveType)) {
            if (nameGiven && !isBlank(rawName)) updates.name = String(rawName).trim();
            if (body.targetBrandId !== undefined) {
                const targetBrandId = body.targetBrandId ? Number(body.targetBrandId) : null;
                updates.targetBrandId = targetBrandId;
                updates.visibility = targetBrandId ? 'private' : 'public';
            }
            return null;
        }

        if (typeGiven) updates.type = rawType;

        if (isCustomType(effectiveType)) {
            const wasCustom = isCustomType(plan.type);
            const name = nameGiven ? rawName : (wasCustom ? plan.name : null);
            if (isBlank(name)) return { error: 'planName is required for custom plans', status: 400 };

            const target = targetGiven ? rawTarget : plan.targetBrandId;
            const brandError = await validateCustomPlanBrand(target, ownerId);
            if (brandError) return { error: brandError, status: 400 };

            updates.name = String(name).trim();
            updates.targetBrandId = Number(target);
            updates.visibility = 'private';
            return null;
        }

        // Non-custom: naam hamesha planType, plan public
        if (typeGiven || nameGiven) updates.name = effectiveType;
        if (typeGiven || targetGiven) {
            updates.targetBrandId = null;
            updates.visibility = 'public';
        }
        return null;
    }

    // ── UPDATE plan ────────────────────────────────────────────────────
    static async update(id, brandId, body, userId) {
        const plan = await Plan.findOne({ where: { id, brandId } });
        if (!plan) return { error: 'Plan not found', status: 404 };

        if (body.price !== undefined) {
            const priceError = validatePlanPrice(body.price, false);
            if (priceError) return { error: priceError, status: 400 };
        }

        if (body.features !== undefined) {
            const featuresError = validatePlanFeatures(body.features, true);
            if (featuresError) return { error: featuresError, status: 400 };
        } else if (!body.forBrandId) {
            const featuresError = validatePlanFeatures(plan.features, true);
            if (featuresError) return { error: featuresError, status: 400 };
        }

        if (body.forBrandId) {
            return PlanService._updateBrandOverride(plan, Number(body.forBrandId), body, userId);
        }

        const fields = [
            'slug', 'price', 'currency',
            'billingCycle', 'features', 'store', 'usage', 'recommended',
        ];

        const updates = { updatedBy: userId };
        fields.forEach(f => { if (body[f] !== undefined) updates[f] = body[f]; });

        const typeRuleError = await PlanService._applyTypeRulesForUpdate(plan, body, brandId, updates);
        if (typeRuleError) return typeRuleError;

        // If slug or name is changing, check uniqueness (case-insensitive for name)
        const orConditions = [];
        if (updates.slug && updates.slug !== plan.slug) orConditions.push({ slug: updates.slug });
        if (updates.name && updates.name.toLowerCase() !== plan.name.toLowerCase()) {
            orConditions.push(sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), Op.eq, updates.name.toLowerCase()));
        }

        if (orConditions.length > 0) {
            const duplicate = await Plan.findOne({
                where: {
                    brandId,
                    id: { [Op.ne]: id },
                    [Op.or]: orConditions
                }
            });
            if (duplicate) return { error: 'A plan with this name already exists for this brand', status: 409 };
        }

        await Plan.update(updates, { where: { id, brandId } });

        const updated = await Plan.findOne({ where: { id, brandId } });
        if (updates.store !== undefined || updates.usage !== undefined) {
            const activeUsages = await PlanUsage.findAll({ where: { planId: id, status: { [Op.in]: ['active', 'exhausted'] } } });
            for (const liveUsage of activeUsages) {
                await PlanService._syncLiveUsageLimits(updated, liveUsage.brandId, userId);
            }
        }

        await PlanService._invalidateListCache(brandId);
        const redisClient = await getRedisClient();
        await redisClient.del(`plan:${brandId}:${id}`);

        return { data: formatPlanPrice(updated) };
    }

    // List caches: owner-filtered, unfiltered (get all) aur landing page
    static async _invalidateListCache(brandId) {
        const redisClient = await getRedisClient();
        await redisClient.del(`plans:${brandId}`);
        await redisClient.del('plans:all');
        await redisClient.del('plans:landing');
    }
    static async _syncLiveUsageLimits(plan, brandId, userId) {
        const override = await PlanBrandOverride.findOne({ where: { planId: plan.id, brandId } });
        const merged = mergeOverride(plan, override);

        const liveUsage = await PlanUsage.findOne({ where: { brandId, planId: plan.id, status: { [Op.in]: ['active', 'exhausted'] } } });
        if (!liveUsage) return;

        const newStoreLimit = merged.store ?? null;
        const newUsageLimit = merged.usage ?? null;
        if (liveUsage.storeLimit !== newStoreLimit || liveUsage.usageLimit !== newUsageLimit) {
            liveUsage.storeLimit = newStoreLimit;
            liveUsage.usageLimit = newUsageLimit;
            // If limit increased (or unlimited now) and was 'exhausted', reactivate it
            if (liveUsage.status === 'exhausted' && (newUsageLimit === null || liveUsage.usageUsed < newUsageLimit)) {
                liveUsage.status = 'active';
            }
            liveUsage.updatedBy = userId || liveUsage.updatedBy;
            await liveUsage.save();

            const redisClient = await getRedisClient();
            await redisClient.del(`planUsage:check:${brandId}`);
        }
    }

    // ── Internal: create/update a per-brand override (base plan untouched) ─
    static async _updateBrandOverride(plan, forBrandId, body, userId) {
        // Validate forBrandId exists before creating override
        const targetBrand = await User.findOne({ where: { id: forBrandId, parentId: 1, userType: { [Op.ne]: 'ens' } } });
        if (!targetBrand) return { error: 'Target brand not found', status: 404 };

        const updates = { updatedBy: userId };
        OVERRIDABLE_FIELDS.forEach((f) => {
            if (body[f] !== undefined) updates[f] = body[f];
        });

        const [override] = await PlanBrandOverride.findOrCreate({
            where: { planId: plan.id, brandId: forBrandId },
            defaults: { planId: plan.id, brandId: forBrandId, createdBy: userId, ...updates },
        });
        await override.update(updates);

        await PlanService._syncLiveUsageLimits(plan, forBrandId, userId);

        const redisClient = await getRedisClient();
        await redisClient.del(`plans:landing`);

        return { data: formatPlanPrice(mergeOverride(plan, override)) };
    }

    // ── DELETE plan ────────────────────────────────────────────────────
    static async remove(id, brandId) {
        const plan = await Plan.findOne({ where: { id, brandId } });
        if (!plan) return { error: 'Plan not found', status: 404 };

        await Plan.destroy({ where: { id, brandId } });

        // Cache invalidate — landing bhi, kyunki delete hui plan wahan se
        // bhi hatni chahiye
        await PlanService._invalidateListCache(brandId);
        const redisClient = await getRedisClient();
        await redisClient.del(`plan:${brandId}:${id}`);

        return { data: { message: 'Plan deleted successfully' } };
    }
}