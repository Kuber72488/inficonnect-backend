import { Op } from 'sequelize';
import { Order, OrderItem, OrderStatusHistory, Customer, Catalogue, Store, StoreUser, Product, ProductVariant, User, sequelize } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { resolveCustomerByToken } from '../helpers/resolveStorefront.js';

const CACHE_TTL = 30;

// Order lifecycle status — separate from the existing Shopify-sync
// "financial_status"/"fulfillment_status" fields, which this file's
// existing methods below (getAll/getById/_formatOrder) keep using untouched.
const ORDER_STATUSES = ['INITIATED', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];

// Valid status transitions based on order flow
const VALID_TRANSITIONS = {
    INITIATED: ['CONFIRMED', 'CANCELLED'],
    CONFIRMED: ['SHIPPED', 'CANCELLED'],
    SHIPPED: ['DELIVERED', 'CANCELLED'],
    DELIVERED: [],  // Terminal state
    CANCELLED: [],  // Terminal state
};

function _isValidStatusTransition(currentStatus, newStatus) {
    if (currentStatus === newStatus) return true;  // No-op is allowed
    return VALID_TRANSITIONS[currentStatus]?.includes(newStatus) ?? false;
}

// ── Cache Invalidation ─────────────────────────────────────────────────
async function _invalidateOrderCache(customerId, orderId = null) {
    const redisClient = await getRedisClient();

    // Invalidate all orders cache for this customer (for microsite)
    await redisClient.del(`cs:orders:${customerId}:all`);

    // Invalidate single order cache if provided
    if (orderId) {
        await redisClient.del(`cs:orders:${orderId}:single`);
    }
}

function _formatOrder(order) {
    return {
        orderId: order.id,
        orderNumber: order.order_number,
        status: order.status,  // ← Custom order status (INITIATED, CONFIRMED, SHIPPED, etc.)
        financialStatus: order.financial_status,  // ← Shopify financial status
        fulfillmentStatus: order.fulfillment_status,
        paymentMethod: order.payment_method,
        orderType: order.order_type,
        storeId: order.storeId,
        totalAmount: order.total_price,
        currency: order.currency,
        placedAt: order.processed_at || order.createdAt,
        shippingAddress: order.shipping_address,
        billingAddress: order.billing_address,
        note: order.note,
        items: (order.line_items || []).map((oi) => ({
            variantId: oi.variant_id,
            title: oi.title,
            variantTitle: oi.variant_title,
            sku: oi.sku,
            quantity: oi.quantity,
            price: oi.price,
            image: oi.variant?.image || oi.product?.image || null,
        })),
    };
}

// ─────────────────────────────────────────────────────────────────────────
// Shared include set for the brand-staff detailed order views (below) —
// used by getAllForBrand, getByIdForBrand and updateStatus so the shape
// stays identical everywhere and there's one query to maintain. Single
// query with joins (no N+1).
// ─────────────────────────────────────────────────────────────────────────
function _detailedIncludes() {
    return [
        {
            model: Customer, as: 'customer',
            attributes: ['id', 'name', 'email', 'phone', 'address', 'city', 'state', 'pincode'],
        },
        {
            model: Catalogue, as: 'catalogue', required: false,
            attributes: ['id', 'name', 'storeId', 'isActive', 'sharedAt'],
        },
        {
            model: Store, as: 'store', required: false,
            attributes: ['id', 'storeCode', 'storeEmail', 'storePhone', 'storeDetails'],
        },
        {
            model: OrderItem, as: 'line_items',
            include: [
                {
                    // Same product fields the catalogue view exposes, so an
                    // order item's product looks as complete as it does there.
                    model: Product, as: 'product', required: false,
                    attributes: [
                        'id', 'product_id', 'title', 'body_html', 'product_type', 'handle',
                        'status', 'tags', 'image', 'images', 'inventory_quantity', 'inventory_status',
                    ],
                },
                {
                    model: ProductVariant, as: 'variant', required: false,
                    attributes: [
                        'id', 'productId', 'brandId', 'variant_id', 'title', 'description', 'sku', 'barcode', 'size',
                        'price', 'mrp', 'image', 'images', 'inventory_quantity',
                        'createdAt', 'updatedAt',
                    ],
                },
            ],
        },
        {
            model: OrderStatusHistory,
            as: 'statusHistory',
            required: false,
            include: [
                {
                    model: User,
                    as: 'changedByUser',
                    attributes: ['id', 'name'],
                    foreignKey: 'changedBy',
                    required: false,
                }
            ]
        },
    ];
}

// ─────────────────────────────────────────────────────────────────────────
// Store-level scope resolution for brand-staff order APIs — same pattern as
// resolveUserScope() in integration-service/analytics.service.js:
// super_admin/ens sees the whole brand, manager role sees their store,
// everyone else is restricted to their own data.
// ─────────────────────────────────────────────────────────────────────────
const ADMIN_ROLES = ['manager'];  // Only manager role gets admin-level view

async function _resolveOrderScope(req) {
    const user = req.user || {};
    const isSuperAdmin = user.userType === 'super_admin' || user.userType === 'ens';
    const userId = user.userId || user.id || null;
    const userType = user.userType || null;
    let storeId = user.storeId ? Number(user.storeId) : null;

    if (!isSuperAdmin && !storeId && userId) {
        try {
            const assignment = await StoreUser.findOne({ where: { userId } });
            if (assignment?.storeId) storeId = Number(assignment.storeId);
        } catch (e) { /* falls through with storeId null — scoped to nothing below */ }
    }

    const isAdminRole = ADMIN_ROLES.includes(userType);

    return { brandId: user.brandId, userId, userType, storeId, isSuperAdmin, isAdminRole };
}

// customerId/token/passwords etc. never touched here — only the whitelisted
// attributes above ever reach the response.
function _formatOrderDetailed(order) {
    const o = order.toJSON ? order.toJSON() : order;
    return {
        id: o.id,
        orderNumber: o.order_number,
        name: o.name,
        status: o.status,
        financialStatus: o.financial_status,
        fulfillmentStatus: o.fulfillment_status,
        paymentMethod: o.payment_method,
        orderType: o.order_type,
        currency: o.currency,
        totalPrice: o.total_price,
        subtotalPrice: o.subtotal_price,
        totalTax: o.total_tax,
        totalDiscounts: o.total_discounts,
        shippingAddress: o.shipping_address,
        billingAddress: o.billing_address,
        note: o.note,
        placedAt: o.processed_at || o.createdAt,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        isInventoryDeducted: Boolean(o.is_inventory_deducted),
        customer: o.customer || null,
        catalogue: o.catalogue || null,
        store: o.store || null,
        items: (o.line_items || []).map((oi) => ({
            id: oi.id,
            productId: oi.productId,
            variantId: oi.variantId,
            title: oi.title,
            variantTitle: oi.variant_title,
            sku: oi.sku,
            barcode: oi.variant?.barcode ?? null,
            quantity: oi.quantity,
            price: oi.price,
            mrp: oi.variant?.mrp ?? null,
            totalDiscount: oi.total_discount,
            // Same shape as the catalogue view's product entry — variant
            // nested INSIDE product (product.variant), same field names —
            // so frontend can reuse the same product-display component for
            // both catalogue and order screens.
            product: oi.product ? {
                id: oi.product.id,
                productId: oi.product.product_id,
                title: oi.product.title,
                image: oi.product.image,
                status: oi.product.status,
                inventoryQuantity: oi.product.inventory_quantity ?? 0,
                inventoryStatus: oi.product.inventory_status ?? null,
                variant: oi.variant ? {
                    id: oi.variant.id,
                    productId: oi.variant.productId,
                    brandId: oi.variant.brandId,
                    barcode: oi.variant.barcode,
                    variant_id: oi.variant.variant_id,
                    title: oi.variant.title,
                    size: oi.variant.size,
                    sku: oi.variant.sku,
                    mrp: oi.variant.mrp,
                    price: oi.variant.price,
                    image: oi.variant.image,
                    images: oi.variant.images,
                    description: oi.variant.description,
                    inventoryQuantity: oi.variant.inventory_quantity ?? 0,
                    inventory_quantity: oi.variant.inventory_quantity ?? 0,
                    createdAt: oi.variant.createdAt,
                    updatedAt: oi.variant.updatedAt,
                } : null,
            } : null,
        })),
        statusHistory: (o.statusHistory || [])
            .slice()
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            .map((h) => ({
                previousStatus: h.previousStatus,
                newStatus: h.newStatus,
                changedBy: h.changedBy,
                changedByName: h.changedByUser?.name || null,
                changedAt: h.createdAt,
            })),
    };
}

// Adjust variant & product inventory when order status transitions (DELIVERED / CANCELLED)
async function _adjustOrderInventory(lineItems, mode, transaction) {
    const affectedProductIds = new Set();

    for (const item of (lineItems || [])) {
        const qty = Number(item.quantity) || 1;

        if (item.variantId) {
            const variant = await ProductVariant.findByPk(item.variantId, { transaction });
            if (variant) {
                const currentQty = Number(variant.inventory_quantity) || 0;
                const newQty = mode === 'deduct'
                    ? Math.max(0, currentQty - qty)
                    : currentQty + qty;

                await variant.update({ inventory_quantity: newQty }, { transaction });

                if (variant.productId) {
                    affectedProductIds.add(variant.productId);
                }
            }
        } else if (item.productId) {
            const prod = await Product.findByPk(item.productId, { transaction });
            if (prod) {
                const currentQty = Number(prod.inventory_quantity) || 0;
                const newQty = mode === 'deduct'
                    ? Math.max(0, currentQty - qty)
                    : currentQty + qty;

                await prod.update({
                    inventory_quantity: newQty,
                    inventory_status: newQty > 0 ? 'in_stock' : 'out_of_stock',
                }, { transaction });
            }
        }
    }

    // Sync parent product totals and status for all affected variants
    for (const productId of affectedProductIds) {
        const variants = await ProductVariant.findAll({
            where: { productId },
            transaction,
        });

        const totalInventory = variants.reduce((sum, v) => sum + (Number(v.inventory_quantity) || 0), 0);
        await Product.update(
            {
                inventory_quantity: totalInventory,
                inventory_status: totalInventory > 0 ? 'in_stock' : 'out_of_stock',
            },
            {
                where: { id: productId },
                transaction,
            }
        );
    }
}

export class OrderService {

    // GET /api/customer/orders/getAll?token=...
    static async getAll(query) {
        const { token } = query;

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId } = found;

        console.log(`[Orders.getAll] Token: ${token.substring(0, 8)}..., Customer ID: ${customer.id}, Catalogue ID: ${catalogueId}`);

        const cacheKey = `cs:orders:${customer.id}:${catalogueId}:all`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        if (cached) {
            console.log(`[Orders.getAll] Cache HIT for customer ${customer.id}, catalogue ${catalogueId}`);
            return { data: JSON.parse(cached) };
        }

        const orders = await Order.findAll({
            where: { customerId: customer.id, catalogueId },
            include: [
                {
                    model: OrderItem,
                    as: 'line_items',
                    include: [
                        {
                            model: Product,
                            as: 'product',
                            required: false,
                            attributes: ['id', 'image'],
                        },
                        {
                            model: ProductVariant,
                            as: 'variant',
                            required: false,
                            attributes: ['id', 'image'],
                        },
                    ],
                },
            ],
            order: [['createdAt', 'DESC']],
        });

        console.log(`[Orders.getAll] Found ${orders.length} orders for customer ${customer.id}`);

        const data = { orders: orders.map(_formatOrder), totalOrders: orders.length };
        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(data));
        return { data };
    }

    // GET /api/customer/orders/:orderId?token=...
    static async getById(orderId, query) {
        const { token } = query;

        if (!orderId) return { error: 'Order ID is required', status: 400 };

        const found = await resolveCustomerByToken(token);
        if (found.error) return found;
        const { customer, catalogueId } = found;

        // Check cache first
        const cacheKey = `cs:orders:${orderId}:${catalogueId}:single`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        if (cached) {
            console.log(`[Orders.getById] Cache HIT for order ${orderId}, catalogue ${catalogueId}`);
            return { data: JSON.parse(cached) };
        }

        const order = await Order.findOne({
            where: { id: orderId, customerId: customer.id, catalogueId },
            include: [
                {
                    model: OrderItem,
                    as: 'line_items',
                    include: [
                        {
                            model: Product,
                            as: 'product',
                            required: false,
                            attributes: ['id', 'image'],
                        },
                        {
                            model: ProductVariant,
                            as: 'variant',
                            required: false,
                            attributes: ['id', 'image'],
                        },
                    ],
                },
            ],
        });
        if (!order) return { error: 'Order not found', status: 404 };

        const data = _formatOrder(order);

        // Cache the result
        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(data));
        console.log(`[Orders.getById] Cache SET for order ${orderId}`);

        return { data };
    }

    // ═══════════════════════════════════════════════════════════════════
    // BRAND-STAFF ORDER MANAGEMENT — authenticated (JWT), scoped by brand +
    // store (super_admin/ens sees the whole brand; store-staff only sees
    // their own store's orders — see _resolveOrderScope above). Separate
    // from the customer-token flow above (getAll/getById are for a customer
    // viewing their own orders on the storefront; these are for brand staff
    // managing orders).
    // ═══════════════════════════════════════════════════════════════════

    // GET /api/customer/orders
    static async getAllForBrand(req) {
        const scope = await _resolveOrderScope(req);
        if (!scope.brandId) return { error: 'Brand ID is missing from user context', status: 400 };

        let { page = 1, limit = 10, status, storeId } = req.query || {};
        page = Math.max(1, Number(page) || 1);
        limit = Math.max(1, Number(limit) || 10);
        const offset = (page - 1) * limit;

        const whereClause = { brandId: scope.brandId };
        if (!scope.isSuperAdmin) {
            if (scope?.isAdminRole && scope?.storeId) {
                // Admin roles see their store's orders (can filter by storeId query param, but limited to their own store)
                whereClause.storeId = Number(storeId) === scope.storeId ? Number(storeId) : scope.storeId;
            } else if (scope?.userId) {
                // Regular staff: see orders from catalogues they created & shared
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId: scope.brandId, staffId: scope.userId },
                    attributes: ['id'],
                    raw: true,
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                whereClause.catalogueId = catalogueIds.length ? { [Op.in]: catalogueIds } : -1;
            } else {
                // No staff ID: no access
                whereClause.catalogueId = -1;
            }
        } else if (storeId) {
            // Super admin explicitly asked to filter to one store
            whereClause.storeId = Number(storeId);
        }
        if (status) {
            if (!ORDER_STATUSES.includes(status)) {
                return { error: `Invalid status. Allowed values: ${ORDER_STATUSES.join(', ')}`, status: 400 };
            }
            whereClause.status = status;
        }

        const { count, rows } = await Order.findAndCountAll({
            where: whereClause,
            include: _detailedIncludes(),
            limit,
            offset,
            order: [['createdAt', 'DESC']],
            distinct: true, // line_items/statusHistory joins would otherwise inflate the count
        });

        return {
            data: {
                totalRecords: count,
                totalPages: Math.ceil(count / limit),
                currentPage: page,
                limit,
                orders: rows.map(_formatOrderDetailed),
            },
        };
    }

    // GET /api/customer/orders/:id
    static async getByIdForBrand(id, req) {
        const scope = await _resolveOrderScope(req);
        if (!scope.brandId) return { error: 'Brand ID is missing from user context', status: 400 };
        if (!id || !Number.isInteger(Number(id))) return { error: 'A valid order id is required', status: 400 };

        const whereClause = { id, brandId: scope.brandId };
        if (!scope.isSuperAdmin) {
            if (scope?.isAdminRole && scope?.storeId) {
                whereClause.storeId = scope.storeId;
            } else if (scope?.userId) {
                // Regular staff: see orders from their catalogues only
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId: scope.brandId, staffId: scope.userId },
                    attributes: ['id'],
                    raw: true,
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                whereClause.catalogueId = catalogueIds.length ? { [Op.in]: catalogueIds } : -1;
            } else {
                whereClause.catalogueId = -1;
            }
        }

        const order = await Order.findOne({
            where: whereClause,
            include: _detailedIncludes(),
        });
        if (!order) return { error: 'Order not found', status: 404 };

        return { data: _formatOrderDetailed(order) };
    }

    // PUT /api/customer/orders/:id — { status: 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | ... }
    static async updateStatus(id, body, req) {
        const scope = await _resolveOrderScope(req);
        if (!scope.brandId) return { error: 'Brand ID is missing from user context', status: 400 };
        if (!id || !Number.isInteger(Number(id))) return { error: 'A valid order id is required', status: 400 };

        const { status } = body || {};
        if (!status || !ORDER_STATUSES.includes(status)) {
            return { error: `Invalid status. Allowed values: ${ORDER_STATUSES.join(', ')}`, status: 400 };
        }

        const whereClause = { id, brandId: scope.brandId };
        if (!scope.isSuperAdmin) {
            if (scope?.isAdminRole && scope?.storeId) {
                whereClause.storeId = scope.storeId;
            } else if (scope?.userId) {
                // Regular staff: update orders from their catalogues only
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId: scope.brandId, staffId: scope.userId },
                    attributes: ['id'],
                    raw: true,
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                whereClause.catalogueId = catalogueIds.length ? { [Op.in]: catalogueIds } : -1;
            } else {
                whereClause.catalogueId = -1;
            }
        }

        const order = await Order.findOne({
            where: whereClause,
            include: [{ model: OrderItem, as: 'line_items' }],
        });
        if (!order) return { error: 'Order not found', status: 404 };

        // Validate status transition
        if (!_isValidStatusTransition(order.status, status)) {
            return {
                error: `Cannot change order status from ${order.status} to ${status}. This status transition is not allowed. Please check the order status and try again.`,
                status: 400,
            };
        }

        const isDeduct = (status === 'DELIVERED' && !order.is_inventory_deducted);
        const isRestock = (status === 'CANCELLED' && order.is_inventory_deducted);
        const statusChanged = (order.status !== status);

        // If status didn't change and no inventory adjustment needed, it's a no-op
        if (!statusChanged && !isDeduct && !isRestock) {
            const current = await Order.findOne({ where: { id: order.id }, include: _detailedIncludes() });
            return { data: _formatOrderDetailed(current) };
        }

        const t = await sequelize.transaction();
        try {
            const previousStatus = order.status;
            const updateFields = { status };

            if (isDeduct) {
                await _adjustOrderInventory(order.line_items, 'deduct', t);
                updateFields.is_inventory_deducted = true;
            } else if (isRestock) {
                await _adjustOrderInventory(order.line_items, 'restock', t);
                updateFields.is_inventory_deducted = false;
            }

            await order.update(updateFields, { transaction: t });

            if (statusChanged) {
                await OrderStatusHistory.create({
                    orderId: order.id,
                    brandId: order.brandId,
                    previousStatus,
                    newStatus: status,
                    changedBy: req.user?.userId || null,
                }, { transaction: t });
            }

            await t.commit();
        } catch (err) {
            await t.rollback();
            throw err;
        }

        // ✅ Invalidate cache so microsite sees updated status
        if (statusChanged) {
            await _invalidateOrderCache(order.customerId, order.id);

            // Send notification to customer when status changes
            const customer = await Customer.findOne({ where: { id: order.customerId } });
            if (customer?.email) {
                const statusMessages = {
                    INITIATED: `Your order #${order.order_number} has been initiated`,
                    CONFIRMED: `Your order #${order.order_number} has been confirmed`,
                    SHIPPED: `Your order #${order.order_number} has been shipped`,
                    DELIVERED: `Your order #${order.order_number} has been delivered. Thank you!`,
                    CANCELLED: `Your order #${order.order_number} has been cancelled`,
                };
                try {
                    // Notification would be sent here (email/SMS)
                    // For now, log the notification intent
                    console.log(`[NOTIFICATION] Order #${order.order_number} status changed to ${status} for customer ${customer.email}`);
                } catch (e) {
                    console.error(`Failed to send notification for order #${order.order_number}:`, e.message);
                }
            }
        }

        const updated = await Order.findOne({ where: { id: order.id }, include: _detailedIncludes() });
        return { data: _formatOrderDetailed(updated) };
    }

    // DELETE /api/customer/orders/:id — only CANCELLED orders can be deleted
    static async deleteOrder(id, req) {
        const scope = await _resolveOrderScope(req);
        if (!scope.brandId) return { error: 'Brand ID is missing from user context', status: 400 };
        if (!id || !Number.isInteger(Number(id))) return { error: 'A valid order id is required', status: 400 };

        const whereClause = { id, brandId: scope.brandId };
        if (!scope.isSuperAdmin) {
            if (scope?.isAdminRole && scope?.storeId) {
                whereClause.storeId = scope.storeId;
            } else if (scope?.userId) {
                // Regular staff: delete orders from their catalogues only
                const staffCatalogues = await Catalogue.findAll({
                    where: { brandId: scope.brandId, staffId: scope.userId },
                    attributes: ['id'],
                    raw: true,
                });
                const catalogueIds = staffCatalogues.map(c => c.id);
                whereClause.catalogueId = catalogueIds.length ? { [Op.in]: catalogueIds } : -1;
            } else {
                whereClause.catalogueId = -1;
            }
        }

        const order = await Order.findOne({ where: whereClause });
        if (!order) return { error: 'Order not found', status: 404 };

        if (order.status !== 'CANCELLED') {
            return { error: 'Only cancelled orders can be deleted. This order cannot be deleted as it is not yet cancelled. Please cancel it first.', status: 400 };
        }

        // OrderItem and OrderStatusHistory both have a DB-level ON DELETE
        // CASCADE to orders.id, so deleting the order cleans up its items
        // and history automatically.
        await Order.destroy({ where: { id: order.id } });

        return { data: { id: order.id, deleted: true } };
    }
}