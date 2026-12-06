import crypto from 'crypto';
import { Op } from 'sequelize';
import { sequelize, Order, OrderItem, CartItem, ProductVariant, Product, Catalogue } from '../../../../shared/models/index.js';
import { resolveCustomerByToken } from '../helpers/resolveStorefront.js';
import { _getOrCreateCart, CartService } from './cart.service.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';

// Order/order-item se woh unique shopify_* id fields chahiye hote hain jo
// sync ke through aate hain (allowNull:false) — storefront se seedha bane
// order ke liye humara apna "LOCAL-" prefixed synthetic id use karte hain.
function _generateOrderNumber() {
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `ORD-${Date.now()}-${rand}`;
}

async function _invalidateOrdersCache(customerId) {
    const redisClient = await getRedisClient();
    const keys = await redisClient.keys(`cs:orders:${customerId}:*`);
    if (keys.length) await redisClient.del(keys);
}

export class CheckoutService {

    // POST /api/customer/checkout
    // body: { token, shippingAddress?, billingAddress?, note? }
    static async checkout(body) {
        const { token, shippingAddress, billingAddress, note } = body;

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId } = found;

        const cart = await _getOrCreateCart(catalogueId, customer.id, customer.brandId);
        const cartItems = await CartItem.findAll({
            where: { cartId: cart.id },
            include: [{
                model: ProductVariant,
                as: 'variant',
                include: [{ model: Product, as: 'product', attributes: ['id', 'title', 'product_id'] }],
            }],
        });

        if (!cartItems.length) {
            return { error: 'Cart is empty, cannot proceed to checkout', status: 400 };
        }

        const subtotal = cartItems.reduce(
            (sum, item) => sum + Number(item.variant?.price || 0) * item.quantity,
            0
        );
        const mrpTotal = cartItems.reduce(
            (sum, item) => sum + Number(item.variant?.mrp || item.variant?.price || 0) * item.quantity,
            0
        );
        const totalDiscounts = Math.max(0, mrpTotal - subtotal);

        const orderNumber = _generateOrderNumber();

        const order = await Order.create({
            brandId: customer.brandId,
            platform: 'custom',
            shopify_order_id: null,
            order_number: orderNumber,
            name: `#${orderNumber}`,
            customerId: customer.id,
            email: customer.email,
            phone: customer.phone,
            currency: 'INR',
            total_price: subtotal,
            subtotal_price: subtotal,
            total_tax: 0,
            total_discounts: Number(totalDiscounts.toFixed(2)),
            financial_status: 'pending',
            fulfillment_status: 'unfulfilled',
            processed_at: new Date(),
            billing_address: billingAddress || customer.address || null,
            shipping_address: shippingAddress || customer.address || null,
            source_name: 'storefront',
            note: note || null,
            catalogueId,
        });

        const orderItems = await Promise.all(cartItems.map((item) => OrderItem.create({
            orderId: order.id,
            brandId: customer.brandId,
            platform: 'custom',
            shopify_line_item_id: `${orderNumber}-${item.variant.id}`,
            productId: item.variant.productId,
            product_id: item.variant.product?.product_id?.toString() || null,
            variantId: item.variant.id,
            variant_id: item.variant.variant_id,
            title: item.variant.title || item.variant.product?.title,
            variant_title: item.variant.title,
            sku: item.variant.sku,
            quantity: item.quantity,
            price: item.variant.price,
            total_discount: Math.max(0, Number(item.variant.mrp || item.variant.price || 0) - Number(item.variant.price || 0)) * item.quantity,
        })));

        // ✅ Order ban gaya — ab cart khaali karo
        await CartService._clearCart(catalogueId, customer.id, customer.brandId);
        await _invalidateOrdersCache(customer.id);

        return {
            data: {
                orderId: order.id,
                orderNumber: order.order_number,
                status: order.financial_status,
                totalAmount: Number(order.total_price),
                currency: order.currency,
                items: orderItems.map((oi) => ({
                    variantId: oi.variant_id,
                    title: oi.title,
                    sku: oi.sku,
                    quantity: oi.quantity,
                    price: oi.price,
                })),
            },
            message: 'Order placed successfully',
        };
    }

    // ─────────────────────────────────────────────────────────────────
    // POST /api/customer/checkout/buyNow
    // body (multiple products):
    //   { token, items: [{ variantId, quantity? }, ...], shippingAddress?, billingAddress?, note? }
    // body (single product — backward compatible):
    //   { token, variantId, quantity?, shippingAddress?, billingAddress?, note? }
    //
    // "Buy Now with COD" — cart bilkul skip, seedha ek ya ek se zyada variants
    // se order ban jaata hai. Payment mode hamesha COD (financial_status:
    // 'pending', jo delivery ke time collect hoga). Order us catalogue ke
    // store/staff se tag ho jaata hai (jo customer ko assign hai) — isi
    // store ka saaman pick hoke customer tak jaayega. Order shared `orders`
    // table me hi banta hai, isliye HQ console aur microsite dono pe wahi
    // order dikhega (jaise cart-checkout wale order dikhte hain).
    // ─────────────────────────────────────────────────────────────────
    static async buyNow(body) {
        const { token, shippingAddress, billingAddress, note } = body;

        // ✅ `items` array preferred hai (multiple products), lekin agar
        // purana single `variantId` bheja gaya hai to usko bhi 1-item array
        // me convert kar lo — dono format chalenge.
        let rawItems = Array.isArray(body.items) ? body.items : null;
        if (!rawItems && body.variantId) {
            rawItems = [{ variantId: body.variantId, quantity: body.quantity }];
        }

        if (!rawItems || !rawItems.length) {
            return { error: 'items array (or variantId) is required', status: 400 };
        }

        // Har item ki quantity normalize + validate karo
        const normalizedItems = [];
        for (const it of rawItems) {
            if (!it?.variantId) return { error: 'variantId is required for each item', status: 400 };
            const qty = Number(it.quantity) > 0 ? Math.floor(Number(it.quantity)) : 1;
            if (!Number.isFinite(qty) || qty < 1) {
                return { error: 'quantity must be at least 1', status: 400 };
            }
            normalizedItems.push({ variantId: it.variantId, quantity: qty });
        }

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId } = found;

        // Catalogue se store/staff nikaalo — isi store ka saaman customer tak jaayega
        const catalogue = catalogueId ? await Catalogue.findByPk(catalogueId) : null;
        const storeId = catalogue?.storeId ?? null;
        const staffId = catalogue?.staffId ?? customer.staffId ?? null;

        // Sab variants ek saath fetch karo (N+1 query se bachne ke liye)
        const variantIds = normalizedItems.map((it) => String(it.variantId));
        const variants = await ProductVariant.findAll({
            where: { variant_id: { [Op.in]: variantIds }, brandId: customer.brandId },
            include: [{ model: Product, as: 'product', attributes: ['id', 'title', 'product_id'] }],
        });

        const variantByShopifyId = new Map(variants.map((v) => [String(v.variant_id), v]));

        // Koi bhi variant na mila to poora request fail karo (partial order nahi banana)
        const missing = variantIds.filter((vid) => !variantByShopifyId.has(vid));
        if (missing.length) {
            return { error: `Product variant(s) not found: ${missing.join(', ')}`, status: 404 };
        }

        let subtotal = 0;
        let totalDiscounts = 0;
        const lineItemsPlan = normalizedItems.map(({ variantId, quantity }) => {
            const variant = variantByShopifyId.get(String(variantId));
            const price = Number(variant.price || 0);
            const mrp = Number(variant.mrp || variant.price || 0);
            subtotal += price * quantity;
            totalDiscounts += Math.max(0, mrp - price) * quantity;
            return { variant, quantity, price, mrp };
        });

        const orderNumber = _generateOrderNumber();

        // One order + all of its items are created atomically — if any item
        // fails to insert, the whole transaction rolls back (including the
        // order row itself), so we never end up with a partially-created
        // order or an order stuck with zero items.
        const { order, orderItems } = await sequelize.transaction(async (transaction) => {
            const order = await Order.create({
                brandId: customer.brandId,
                platform: 'custom',
                shopify_order_id: null,
                order_number: orderNumber,
                name: `#${orderNumber}`,
                customerId: customer.id,
                email: customer.email,
                phone: customer.phone,
                currency: 'INR',
                total_price: subtotal,
                subtotal_price: subtotal,
                total_tax: 0,
                total_discounts: Number(totalDiscounts.toFixed(2)),
                // COD hai — payment abhi collect nahi hua, delivery ke time hoga
                financial_status: 'pending',
                fulfillment_status: 'unfulfilled',
                payment_method: 'cod',
                order_type: 'buy_now',
                storeId,
                staffId,
                catalogueId,
                processed_at: new Date(),
                billing_address: billingAddress || customer.address || null,
                shipping_address: shippingAddress || customer.address || null,
                source_name: 'storefront-buynow',
                note: note || null,
            }, { transaction });

            // All items from this ONE buyNow request are attached to this
            // SAME order.id — one checkout = one Order, many OrderItems.
            const orderItems = await Promise.all(lineItemsPlan.map(({ variant, quantity, price, mrp }) => OrderItem.create({
                orderId: order.id,
                brandId: customer.brandId,
                platform: 'custom',
                shopify_line_item_id: `${orderNumber}-${variant.id}`,
                productId: variant.productId,
                product_id: variant.product?.product_id?.toString() || null,
                variantId: variant.id,
                variant_id: variant.variant_id,
                title: variant.title || variant.product?.title,
                variant_title: variant.title,
                sku: variant.sku,
                quantity,
                price: variant.price,
                total_discount: Math.max(0, mrp - price) * quantity,
            }, { transaction })));

            return { order, orderItems };
        });

        // ✅ Buy Now se order ban gaya — cart bhi khaali kar do
        await CartService._clearCart(catalogueId, customer.id, customer.brandId);
        await _invalidateOrdersCache(customer.id);

        return {
            data: {
                orderId: order.id,
                orderNumber: order.order_number,
                status: order.financial_status,
                fulfillmentStatus: order.fulfillment_status,
                paymentMethod: order.payment_method,
                orderType: order.order_type,
                storeId: order.storeId,
                totalAmount: Number(order.total_price),
                currency: order.currency,
                note: order.note,
                items: orderItems.map((oi) => ({
                    variantId: oi.variant_id,
                    title: oi.title,
                    sku: oi.sku,
                    quantity: oi.quantity,
                    price: oi.price,
                })),
            },
            message: 'Order placed successfully (COD)',
        };
    }
}