import { Cart, CartItem, ProductVariant, Product } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { resolveCustomerByToken, resolveVariantByVariantId, formatItem } from '../helpers/resolveStorefront.js';

const CACHE_TTL = 60;

async function _invalidateCache(catalogueId) {
    const redisClient = await getRedisClient();
    const keys = await redisClient.keys(`cs:cart:${catalogueId}:*`);
    if (keys.length) await redisClient.del(keys);
}

// Ek catalogue ka ek hi cart hota hai — catalogueId se scope.
async function _getOrCreateCart(catalogueId, customerId, brandId) {
    const [cart] = await Cart.findOrCreate({
        where: { catalogueId },
        defaults: { catalogueId, customerId, brandId },
    });
    return cart;
}

async function _buildCartResponse(cart) {
    const items = await CartItem.findAll({
        where: { cartId: cart.id },
        include: [{
            model: ProductVariant,
            as: 'variant',
            include: [{ model: Product, as: 'product', attributes: ['id', 'title', 'image', 'images', 'handle'] }],
        }],
        order: [['createdAt', 'ASC']],
    });

    const formatted = items.map(formatItem);
    const totalItems = formatted.reduce((sum, i) => sum + (i.quantity || 0), 0);
    const subtotal = formatted.reduce((sum, i) => sum + (Number(i.price || 0) * (i.quantity || 0)), 0);

    return {
        cartId: cart.id,
        items: formatted,
        totalItems,
        subtotal: Number(subtotal.toFixed(2)),
    };
}

export class CartService {

    static async _addOne(customer, cart, variantId, quantity, catalogueBrandId) {
        const qty = Number(quantity) > 0 ? Number(quantity) : 1;

        const variantResult = await resolveVariantByVariantId(variantId, catalogueBrandId);
        if (variantResult.error) return variantResult;
        const { variant } = variantResult;

        const [cartItem, created] = await CartItem.findOrCreate({
            where: { cartId: cart.id, variantId: variant.id },
            defaults: { cartId: cart.id, variantId: variant.id, quantity: qty },
        });
        if (!created) {
            await cartItem.update({ quantity: cartItem.quantity + qty });
        }
        return { success: true, variantId };
    }

    static async add(body) {
        const { token, variantId, quantity, items } = body;

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId, catalogue } = found;

        const catalogueBrandId = catalogue.brandId;
        const cart = await _getOrCreateCart(catalogueId, customer.id, catalogueBrandId);

        if (Array.isArray(items) && items.length) {
            const results = [];
            for (const item of items) {
                const result = await CartService._addOne(customer, cart, item.variantId, item.quantity, catalogueBrandId);
                results.push(
                    result.error
                        ? { variantId: item.variantId, success: false, error: result.error }
                        : { variantId: item.variantId, success: true }
                );
            }

            await _invalidateCache(catalogueId);
            const data = await _buildCartResponse(cart);
            const failedCount = results.filter((r) => !r.success).length;

            return {
                data: { ...data, results },
                message: failedCount
                    ? `${results.length - failedCount}/${results.length} items added to cart`
                    : 'Items added to cart',
            };
        }

        const result = await CartService._addOne(customer, cart, variantId, quantity, catalogueBrandId);
        if (result.error) return result;

        await _invalidateCache(catalogueId);
        const data = await _buildCartResponse(cart);
        return { data, message: 'Item added to cart' };
    }

    static async remove(body) {
        const { token, variantId } = body;

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId, catalogue } = found;

        const catalogueBrandId = catalogue.brandId;
        const variantResult = await resolveVariantByVariantId(variantId, catalogueBrandId);
        if (variantResult.error) return variantResult;
        const { variant } = variantResult;

        const cart = await _getOrCreateCart(catalogueId, customer.id, catalogueBrandId);
        await CartItem.destroy({ where: { cartId: cart.id, variantId: variant.id } });

        await _invalidateCache(catalogueId);
        const data = await _buildCartResponse(cart);
        return { data: { totalItems: data.totalItems }, message: 'Item removed from cart' };
    }

    static async update(body) {
        const { token, variantId, quantity } = body;

        if (quantity === undefined || quantity === null) {
            return { error: 'quantity is required', status: 400 };
        }

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId, catalogue } = found;

        const catalogueBrandId = catalogue.brandId;
        const variantResult = await resolveVariantByVariantId(variantId, catalogueBrandId);
        if (variantResult.error) return variantResult;
        const { variant } = variantResult;

        const cart = await _getOrCreateCart(catalogueId, customer.id, catalogueBrandId);
        const cartItem = await CartItem.findOne({ where: { cartId: cart.id, variantId: variant.id } });
        if (!cartItem) return { error: 'Item not found in cart', status: 404 };

        const qty = Number(quantity);
        if (qty <= 0) {
            await cartItem.destroy();
        } else {
            await cartItem.update({ quantity: qty });
        }

        await _invalidateCache(catalogueId);
        const data = await _buildCartResponse(cart);
        return { data, message: 'Cart updated' };
    }

    static async get(query) {
        const { token } = query;

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId } = found;

        const cacheKey = `cs:cart:${catalogueId}:summary`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        if (cached) return { data: JSON.parse(cached) };

        const cart = await _getOrCreateCart(catalogueId, customer.id, customer.brandId);
        const data = await _buildCartResponse(cart);

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(data));
        return { data };
    }

    // ✅ Internal use — checkout ke baad cart clear karne ke liye
    static async _clearCart(catalogueId, customerId, brandId) {
        const cart = await _getOrCreateCart(catalogueId, customerId, brandId);
        await CartItem.destroy({ where: { cartId: cart.id } });
        await _invalidateCache(catalogueId);
        return cart;
    }
}

export { _getOrCreateCart, _buildCartResponse };