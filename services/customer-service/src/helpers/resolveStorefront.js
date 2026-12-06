import { Catalogue, Customer, Product, ProductVariant } from '../../../../shared/models/index.js';

// shareToken se Catalogue → uska customerId nikaal ke Customer resolve karta hai
export async function resolveCustomerByToken(token) {
    if (!token?.toString().trim()) {
        return { error: 'Token is required', status: 400 };
    }
    const catalogue = await Catalogue.findOne({ where: { shareToken: token.toString().trim(), isActive: true } });
    if (!catalogue) {
        return { error: 'Invalid or expired token', status: 401 };
    }

    // ✅ Expiry check — agar shareToken expire ho chuka hai to error do
    if (catalogue.shareTokenNeverExpires !== true && catalogue.shareTokenExpiresAt) {
        if (new Date() > new Date(catalogue.shareTokenExpiresAt)) {
            return { error: 'This share link has expired.', status: 410 };
        }
    }

    if (!catalogue.customerId) {
        return { error: 'No customer linked to this catalogue', status: 400 };
    }

    const customer = await Customer.findOne({ where: { id: catalogue.customerId } });
    if (!customer) {
        return { error: 'Customer not found', status: 404 };
    }

    // catalogueId aur catalogue dono return karo — cart/wishlist ko isi se scope karna hai
    return { customer, catalogueId: catalogue.id, catalogue };
}

export async function resolveVariantByVariantId(variantId, brandId) {
    if (!variantId?.toString().trim()) {
        return { error: 'variantId is required', status: 400 };
    }
    const variant = await ProductVariant.findOne({
        where: { variant_id: variantId.toString().trim(), brandId },
        include: [{ model: Product, as: 'product', attributes: ['id', 'title', 'image', 'images', 'handle'] }],
    });
    if (!variant) {
        return { error: 'Product variant not found', status: 404 };
    }
    return { variant };
}

export function formatItem(row) {
    const variant = row.variant;
    const product = variant?.product;
    const inventoryQuantity = variant?.inventory_quantity ?? 0;
    return {
        variantId: variant?.variant_id,
        productId: product?.id ?? null,
        title: variant?.title || product?.title || null,
        image: variant?.image || product?.image || (product?.images?.[0] ?? null),
        price: variant?.price ?? null,
        mrp: variant?.mrp ?? null,
        size: variant?.size ?? null,
        sku: variant?.sku ?? null,
        inventoryQuantity,
        inventoryStatus: inventoryQuantity > 0 ? 'in_stock' : 'out_of_stock',
        ...(row.quantity !== undefined ? { quantity: row.quantity } : {}),
    };
}