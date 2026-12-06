import { Wishlist, WishlistItem, ProductVariant, Product } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { resolveCustomerByToken, resolveVariantByVariantId, formatItem } from '../helpers/resolveStorefront.js';

const CACHE_TTL = 60;

async function _invalidateCache(customerId) {
    const redisClient = await getRedisClient();
    const keys = await redisClient.keys(`cs:wishlist:${customerId}:*`);
    if (keys.length) await redisClient.del(keys);
}

async function _getOrCreateWishlist(customerId, brandId, catalogueId) {
    const [wishlist] = await Wishlist.findOrCreate({
        where: { customerId, brandId, catalogueId },
        defaults: { customerId, brandId, catalogueId },
    });
    return wishlist;
}

async function _buildWishlistResponse(wishlist, catalogueId) {
    const items = await WishlistItem.findAll({
        where: {
            wishlistId: wishlist.id,
            catalogueId: catalogueId  // ← Filter by catalogue
        },
        include: [{
            model: ProductVariant,
            as: 'variant',
            include: [{ model: Product, as: 'product', attributes: ['id', 'title', 'image', 'images', 'handle'] }],
        }],
        order: [['createdAt', 'DESC']],
    });

    const formatted = items.map(formatItem);
    return { items: formatted, count: formatted.length };
}

export class WishlistService {

    // Single {variantId} ko wishlist mein add karta hai — bulk add isi ko reuse karta hai.
    static async _addOne(customer, wishlist, variantId, catalogueId, catalogueBrandId) {
        const variantResult = await resolveVariantByVariantId(variantId, catalogueBrandId);
        if (variantResult.error) return variantResult;
        const { variant } = variantResult;

        await WishlistItem.findOrCreate({
            where: { wishlistId: wishlist.id, variantId: variant.id, catalogueId: catalogueId },
            defaults: { wishlistId: wishlist.id, variantId: variant.id, catalogueId: catalogueId },
        });
        return { success: true };
    }

    // Accepts either:
    //   { token, variantId }            -> single add
    //   { token, variantIds: ["...", "..."] } -> bulk add (multiple products)
    static async add(body) {
        const { token, variantId, variantIds } = body;

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId, catalogue } = found;

        const catalogueBrandId = catalogue.brandId;
        const wishlist = await _getOrCreateWishlist(customer.id, catalogueBrandId, catalogueId);

        // ── Bulk mode ──────────────────────────────────────────────────────
        if (Array.isArray(variantIds) && variantIds.length) {
            const results = [];
            for (const vId of variantIds) {
                const result = await WishlistService._addOne(customer, wishlist, vId, catalogueId, catalogueBrandId);
                results.push(
                    result.error
                        ? { variantId: vId, success: false, error: result.error }
                        : { variantId: vId, success: true }
                );
            }

            await _invalidateCache(customer.id);
            const count = await WishlistItem.count({ where: { wishlistId: wishlist.id, catalogueId: catalogueId } });
            const failedCount = results.filter((r) => !r.success).length;

            return {
                data: { wishlistCount: count, results },
                message: failedCount
                    ? `${results.length - failedCount}/${results.length} items added to wishlist`
                    : 'Added to wishlist',
            };
        }

        // ── Single item mode ───────────────────────────────────────────────
        const result = await WishlistService._addOne(customer, wishlist, variantId, catalogueId, catalogueBrandId);
        if (result.error) return result;

        await _invalidateCache(customer.id);
        const count = await WishlistItem.count({ where: { wishlistId: wishlist.id, catalogueId: catalogueId } });
        return { data: { wishlistCount: count }, message: 'Added to wishlist' };
    }

    static async remove(body) {
        const { token, variantId } = body;

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId, catalogue } = found;

        const variantResult = await resolveVariantByVariantId(variantId, catalogue.brandId);
        if (variantResult.error) return variantResult;
        const { variant } = variantResult;

        const wishlist = await _getOrCreateWishlist(customer.id, customer.brandId, catalogueId);
        await WishlistItem.destroy({ where: { wishlistId: wishlist.id, variantId: variant.id, catalogueId: catalogueId } });

        await _invalidateCache(customer.id);
        const count = await WishlistItem.count({ where: { wishlistId: wishlist.id, catalogueId: catalogueId } });
        return { data: { wishlistCount: count }, message: 'Removed from wishlist' };
    }

    static async get(query) {
        const { token } = query;

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId } = found;

        const cacheKey = `cs:wishlist:${customer.id}:${catalogueId}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        if (cached) return { data: JSON.parse(cached) };

        const wishlist = await _getOrCreateWishlist(customer.id, customer.brandId, catalogueId);
        const data = await _buildWishlistResponse(wishlist, catalogueId);

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(data));
        return { data };
    }
}