import { v4 as uuidv4 } from 'uuid';
import { Op } from 'sequelize';
import axios from 'axios';
import { sequelize, Customer, Catalogue, CatalogueProduct, Product, ProductVariant, User, Store, CatalogueNote, StoreUser, BrandSetting, CatalogueStore, NoteConfiguration, Campaign, CampaignCatalogue, MicrositeConfig, MicrositeHit, CatalogueLinkView, PlanUsage } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { uploadToCloudinary, deleteFromCloudinary } from '../config/cloudinary.js';

const CACHE_TTL = 60;

const MASTER_SERVICE_URL =
    process.env.MASTER_SERVICE_URL ||
    (process.env.NODE_ENV === 'production'
        ? 'http://master-service-service'
        : `http://localhost:${process.env.MASTER_SERVICE_PORT || 3005}`);

// ── Plan "Usage Limit" ab CATALOGUE COUNT govern karta hai (microsite hit
// nahi) — admin jo Usage Limit set karega, brand sirf utne hi catalogue
// create kar payega. Same pattern jo store-limit ke liye integration-service
// me use hota hai: direct DB check (fast + reliable), HTTP fallback agar
// direct DB access fail ho jaaye.
const PlanUsageClient = {
    async canCreateCatalogue(brandId) {
        try {
            const usage = await PlanUsage.findOne({ where: { brandId } });
            if (!usage) {
                // Brand ke paas PlanUsage record hi nahi to default allow.
                return { allowed: true, remaining: null };
            }

            if (usage.status !== 'active') {
                return { allowed: false, error: `Plan is ${usage.status}. Please activate a plan to create catalogues.`, status: 403 };
            }

            if (usage.usageLimit === null || usage.usageLimit === undefined) {
                return { allowed: true, remaining: null };
            }

            const actualCatalogueCount = await Catalogue.count({ where: { brandId } });
            const remaining = usage.usageLimit - actualCatalogueCount;
            if (remaining <= 0) {
                return { allowed: false, remaining: 0, error: 'Catalogue limit reached for current plan', status: 403 };
            }
            return { allowed: true, remaining };
        } catch (err) {
            console.error('[PlanUsageClient.canCreateCatalogue] direct DB check failed, attempting HTTP fallback:', err.message);
            try {
                const res = await axios.get(`${MASTER_SERVICE_URL}/api/master/plan-usage/catalogue/check`, {
                    params: { brandId },
                    timeout: 5000,
                });
                return res.data?.data || { allowed: true };
            } catch (httpErr) {
                console.error('[PlanUsageClient.canCreateCatalogue] fallback failed, allowing creation:', httpErr.message);
                return { allowed: true };
            }
        }
    },

    // Catalogue create hone ke BAAD counter +1 — best-effort
    async consumeCatalogue(brandId, userId) {
        try {
            const usage = await PlanUsage.findOne({ where: { brandId } });
            if (usage) {
                usage.usageUsed = (usage.usageUsed || 0) + 1;
                if (usage.usageLimit !== null && usage.usageLimit !== undefined && usage.usageUsed >= usage.usageLimit) {
                    usage.status = 'exhausted';
                }
                if (userId) usage.updatedBy = userId;
                await usage.save();
            }
        } catch (err) {
            console.error('[PlanUsageClient.consumeCatalogue] direct DB update failed, attempting HTTP fallback:', err.message);
            try {
                await axios.post(`${MASTER_SERVICE_URL}/api/master/plan-usage/catalogue/consume`, { brandId }, { timeout: 5000 });
            } catch (httpErr) {
                console.error('[PlanUsageClient.consumeCatalogue] failed (non-fatal):', httpErr.message);
            }
        }
    },

    // Catalogue delete hone par ek slot free karo — best-effort
    async releaseCatalogue(brandId) {
        try {
            const usage = await PlanUsage.findOne({ where: { brandId } });
            if (usage) {
                usage.usageUsed = Math.max(0, (usage.usageUsed || 0) - 1);
                if (usage.status === 'exhausted') usage.status = 'active';
                await usage.save();
            }
        } catch (err) {
            console.error('[PlanUsageClient.releaseCatalogue] direct DB update failed, attempting HTTP fallback:', err.message);
            try {
                await axios.post(`${MASTER_SERVICE_URL}/api/master/plan-usage/catalogue/release`, { brandId }, { timeout: 5000 });
            } catch (httpErr) {
                console.error('[PlanUsageClient.releaseCatalogue] failed (non-fatal):', httpErr.message);
            }
        }
    },
};

function toISTString(date) {
    if (!date) return null;
    const d = new Date(date);
    const tzOffset = 5.5 * 60 * 60 * 1000;
    const localTime = new Date(d.getTime() + tzOffset);
    return localTime.toISOString().slice(0, -1) + '+05:30';
}

function formatAssignedStores(assignedStores) {
    if (!Array.isArray(assignedStores) || !assignedStores.length) return [];
    return assignedStores.map(asItem => {
        const storeObj = asItem.store || {};
        const storeDetailsName = storeObj.storeDetails?.name || storeObj.storeDetails?.storeName || storeObj.name || null;
        return {
            store: {
                id: asItem.storeId || storeObj.id || null,
                storeCode: storeObj.storeCode || null,
                name: storeDetailsName
            },
            assignedBy: asItem.assignedBy ? {
                id: asItem.assignedBy.id,
                name: asItem.assignedBy.name,
                email: asItem.assignedBy.email,
                phone: asItem.assignedBy.phone,
                userType: asItem.assignedBy.userType
            } : null,
            assignedAt: asItem.createdAt ? toISTString(asItem.createdAt) : null
        };
    });
}


async function getAssignedStoreIds(userId, defaultStoreId) {
    const assignments = await StoreUser.findAll({ where: { userId } });
    const storeIds = assignments.map(a => a.storeId);
    if (defaultStoreId) storeIds.push(Number(defaultStoreId));
    return [...new Set(storeIds)];
}
// ─────────────────────────────────────────────────────────────────────────────
// CACHE HELPERS
// ─────────────────────────────────────────────────────────────────────────────
async function _invalidateListCache(brandId) {
    const redisClient = await getRedisClient();
    const keysAll = await redisClient.keys(`mgr:catalogues:all:brand:${brandId}:*`);
    const keysStore = await redisClient.keys(`mgr:catalogues:store:${brandId}:*`);
    const keys = [...keysAll, ...keysStore];
    if (keys.length) await redisClient.del(keys);
}

async function _invalidateOneCache(id) {
    const redisClient = await getRedisClient();
    const keys = await redisClient.keys(`mgr:catalogues:${id}:*`);
    if (keys.length) await redisClient.del(keys);
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Customer Resolution / Inline Creation
// ─────────────────────────────────────────────────────────────────────────────
async function _resolveOrCreateCustomer({ customerId, newCustomer, phoneNumber, customerName }, brandId, staffId, isBrandCreator, transaction, isShareAction = false) {
    let parsedNewCustomer = newCustomer;
    if (typeof parsedNewCustomer === 'string') {
        try { parsedNewCustomer = JSON.parse(parsedNewCustomer); } catch (e) { }
    }

    let resolvedCustomerId = customerId ? Number(customerId) : null;
    let resolvedCustomerPhone = phoneNumber || parsedNewCustomer?.phone || null;

    if (resolvedCustomerId) {
        const customer = await Customer.findOne({
            where: { id: resolvedCustomerId, brandId, isActive: true },
            transaction
        });
        if (!customer) throw { error: 'Customer not found or access denied', status: 404 };
        resolvedCustomerId = customer.id;
        if (!resolvedCustomerPhone) resolvedCustomerPhone = customer.phone;
    } else if (parsedNewCustomer || (isShareAction && (phoneNumber || customerName))) {
        const custPhone = parsedNewCustomer?.phone || phoneNumber;
        const custName = parsedNewCustomer?.name || customerName || 'Valued Customer';
        const custEmail = parsedNewCustomer?.email || null;

        if (!custPhone) {
            throw { error: 'Phone number or newCustomer details are required to assign a customer for share action', status: 400 };
        }

        const cleanPhone = String(custPhone).replace(/\D/g, '');
        const last10 = cleanPhone.slice(-10);
        const with91 = `91${last10}`;
        const withPlus91 = `+91${last10}`;

        let customer = await Customer.findOne({
            where: {
                brandId,
                phone: { [Op.in]: [cleanPhone, last10, with91, withPlus91] },
                isActive: true
            },
            transaction
        });

        if (!customer) {
            customer = await Customer.create({
                brandId,
                name: custName,
                phone: custPhone.startsWith('+') ? custPhone : `+91${last10}`,
                email: custEmail,
                createdBy: isBrandCreator ? brandId : staffId,
                updatedBy: isBrandCreator ? brandId : staffId,
                isActive: true
            }, { transaction });
        }

        resolvedCustomerId = customer.id;
        resolvedCustomerPhone = customer.phone;
    }

    return { resolvedCustomerId, resolvedCustomerPhone };
}

export class CatalogueService {

    // ─────────────────────────────────────────────────────────────────────
    // CREATE (Main Entry Point)
    // ─────────────────────────────────────────────────────────────────────
    static async create(body, req) {
        return CatalogueService.saveOrShare(body, req);
    }

    // ─────────────────────────────────────────────────────────────────────
    // SAVE OR SHARE (Orchestrator)
    // ─────────────────────────────────────────────────────────────────────
    static async saveOrShare(body, req) {
        const { action = 'save', catalogueId } = body;
        const normalizedAction = String(action).toLowerCase();
        if (!['save', 'share'].includes(normalizedAction)) {
            return { error: "action must be either 'save' or 'share'", status: 400 };
        }

        const isShare = normalizedAction === 'share';

        if (isShare && catalogueId) {
            const existingCatalogue = await Catalogue.findOne({
                where: {
                    id: catalogueId,
                    brandId: req.user.brandId
                }
            });

            if (!existingCatalogue) {
                return {
                    error: 'Catalogue not found',
                    status: 404
                };
            }

            return CatalogueService.share(
                catalogueId,
                req,
                req.file
            );
        }
        const creationResult = await CatalogueService._createCatalogueWithVariants(body, req, isShare);
        if (creationResult.error) return creationResult;

        if (!isShare) {
            if (req.file) {
                let uploadedPdfUrl = null;
                try {
                    const cloudRes = await uploadToCloudinary(req.file.buffer, 'catalogues');
                    uploadedPdfUrl = cloudRes?.secure_url || cloudRes?.url;
                    if (!uploadedPdfUrl) {
                        throw new Error('No URL returned from Cloudinary');
                    }

                    creationResult.data.pdfDownloadUrl = uploadedPdfUrl;
                    await Catalogue.update(
                        { pdfUrl: uploadedPdfUrl },
                        {
                            where: {
                                id: creationResult.meta.catalogue.id,
                                brandId: req.user.brandId
                            }
                        }
                    );
                    creationResult.data.pdfUrl = uploadedPdfUrl;
                    await _invalidateOneCache(creationResult.meta.catalogue.id);
                } catch (pdfErr) {
                    console.error('[PDF Upload Error on Save]', pdfErr);
                    if (uploadedPdfUrl) {
                        await deleteFromCloudinary(uploadedPdfUrl).catch(() => { });
                    }
                    try {
                        await CatalogueProduct.destroy({ where: { catalogueId: creationResult.meta.catalogue.id } });
                        await Catalogue.destroy({ where: { id: creationResult.meta.catalogue.id } });
                        await _invalidateOneCache(creationResult.meta.catalogue.id);
                        await _invalidateListCache(req.user.brandId);
                    } catch (cleanupErr) { }
                    return {
                        error: pdfErr.message || 'PDF upload failed',
                        status: 500
                    };
                }
            }
            return { data: creationResult.data };
        }

        // Action = share: invoke share() cleanly with optional PDF file (req.file)
        const { catalogue, resolvedCustomerPhone } = creationResult.meta;
        let shareResult;
        try {
            shareResult = await CatalogueService.share(catalogue.id, req, req.file, { phoneNumber: resolvedCustomerPhone });
        } catch (shareErr) {
            shareResult = {
                error: shareErr.error || shareErr.message || 'Share execution failed',
                status: shareErr.status || 500
            };
        }

        if (shareResult.error) {
            // Cleanup all related data created during save flow (CatalogueProducts + Catalogue)
            try {
                await CatalogueProduct.destroy({ where: { catalogueId: catalogue.id } });
                await Catalogue.destroy({ where: { id: catalogue.id } });
                await _invalidateOneCache(catalogue.id);
                await _invalidateListCache(req.user.brandId);
            } catch (cleanupErr) {
                console.error('[Cleanup Error on Failed Share]', cleanupErr);
            }

            return {
                error: shareResult.error,
                status: shareResult.status || 400
            };
        }

        return {
            data: shareResult.data
        };
    }

    // ─────────────────────────────────────────────────────────────────────
    // INTERNAL: Atomic Creation of Catalogue & Variant Insertion
    // ─────────────────────────────────────────────────────────────────────
    static async _createCatalogueWithVariants(body, req, isShareAction = false) {
        const {
            name,
            storeId: bodyStoreId,
            customerId,
            newCustomer,
            phoneNumber,
            customerName,
            customNote,
            noteId,
            variants,
            items,
        } = body;
        const { userId: staffId, brandId } = req.user;
        const isBrandCreator = req.user.userType === 'super_admin' || req.user.userType === 'ens';

        if (!name?.trim()) return { error: 'Catalogue name is required', status: 400 };

        // Plan ke "Usage Limit" ke against check karo — bina limit ke aage
        // nahi badhne dena. Admin panel me jo Usage Limit set hoti hai wahi
        // ab max catalogue count decide karti hai (microsite hit nahi).
        const catalogueCheck = await PlanUsageClient.canCreateCatalogue(brandId);
        if (!catalogueCheck.allowed) {
            return { error: catalogueCheck.error || 'Catalogue limit reached for current plan', status: catalogueCheck.status || 403 };
        }

        if (noteId !== undefined && customNote !== undefined) {
            return { error: 'Both noteId and customNote cannot be provided', status: 400 };
        }

        const noteConfig = await NoteConfiguration.findOne({ where: { brandId } });
        const isNoteEditable = noteConfig ? noteConfig.isNoteEditable : false;
        if (customNote?.trim() && !isNoteEditable) {
            const matchesDefault = await CatalogueNote.findOne({
                where: { brandId, content: customNote.trim() }
            });
            if (!matchesDefault) {
                return { error: 'Custom notes are disabled. You can only select from pre-defined default notes.', status: 400 };
            }
        }

        let catalogueNote = customNote?.trim();
        // if (!catalogueNote && noteId) {
        //     const selectedNote = await CatalogueNote.findOne({
        //         where: { id: noteId, brandId },
        //     });
        //     if (!selectedNote) return { error: `Note with id '${noteId}' not found`, status: 404 };
        //     catalogueNote = selectedNote.content;
        // }

        // if (!catalogueNote) {
        //     return {
        //         error: 'Please provide a note for this catalogue.',
        //         status: 400
        //     };
        // }

        let resolvedStoreId = null;
        if (bodyStoreId !== undefined && bodyStoreId !== null && bodyStoreId !== '') {
            const numericStoreId = Number(bodyStoreId);
            if (isNaN(numericStoreId)) {
                return { error: 'Invalid storeId provided', status: 400 };
            }
            const validStore = await Store.findOne({ where: { id: numericStoreId, brandId, isActive: true } });
            if (!validStore) {
                return { error: 'Store not found or access denied for this brand', status: 404 };
            }

            if (!isBrandCreator) {
                const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
                if (!assignedStoreIds.includes(numericStoreId)) {
                    return { error: 'Access denied: You are not assigned to this store', status: 403 };
                }
            }

            resolvedStoreId = validStore.id;
        } else {
            const staffAssignment = await StoreUser.findOne({ where: { userId: staffId } });
            resolvedStoreId = req.user.storeId || staffAssignment?.storeId || null;

            if (!resolvedStoreId && !isBrandCreator) {
                return { error: 'You must be assigned to a store to create a catalogue', status: 403 };
            }

            if (isBrandCreator) {
                resolvedStoreId = null;
            }
        }

        // Ek store ke andar do catalogue ka naam same nahi ho sakta — warna
        // staff ko list/share me pata hi nahi chalta kaunsa wala kaunsa hai.
        // Case aur extra spaces ignore karke compare hota hai, taaki
        // "Diwali Offer" aur "diwali offer " duplicate hi maane jaayein.
        // Brand-level (ENS/super admin) catalogues ka storeId null hota hai —
        // wo aapas me compare hote hain, kisi store ke saath nahi.
        const trimmedName = name.trim();
        const duplicate = await Catalogue.findOne({
            where: {
                brandId,
                storeId: resolvedStoreId,
                [Op.and]: sequelize.where(
                    sequelize.fn('lower', sequelize.col('name')),
                    trimmedName.toLowerCase()
                ),
            },
            attributes: ['id', 'name'],
        });
        if (duplicate) {
            const scopeLabel = resolvedStoreId ? 'in this store' : 'for this brand';
            return {
                error: `A catalogue named '${duplicate.name}' already exists ${scopeLabel}. Please choose a different name.`,
                status: 409,
            };
        }

        // Extract raw items
        let rawItems = [];
        let parsedVariants = variants;
        if (typeof parsedVariants === 'string') {
            try { parsedVariants = JSON.parse(parsedVariants); } catch (e) { }
        }
        let parsedItems = items;
        if (typeof parsedItems === 'string') {
            try { parsedItems = JSON.parse(parsedItems); } catch (e) { }
        }

        if (Array.isArray(parsedVariants)) {
            rawItems = parsedVariants;
        } else if (Array.isArray(parsedItems)) {
            rawItems = parsedItems;
        } else if (body && typeof body === 'object') {
            if (Array.isArray(body.productIds)) {
                rawItems = body.productIds.map(id => ({ variantId: id }));
            }
        }

        // Validate that each variant has a valid variantId
        for (let idx = 0; idx < rawItems.length; idx++) {
            const item = rawItems[idx];
            if (item !== null && item !== undefined && typeof item === 'object') {
                const vId = item.variantId ?? item.variant_id ?? item.variantIds ?? item.productId ?? item.id;
                if (vId === null || vId === undefined) {
                    return {
                        error: `Variant at position ${idx + 1} has no valid variantId. Please select a product variant before creating the catalogue.`,
                        status: 400
                    };
                }
            }
        }

        const flattenedItems = [];
        for (const item of rawItems) {
            if (item === null || item === undefined) continue;
            if (typeof item === 'number' || typeof item === 'string') {
                flattenedItems.push({ variantId: item, note: null, sortOrder: 0 });
            } else if (typeof item === 'object') {
                const vId = item.variantId ?? item.variantIds ?? item.productId ?? item.id;
                const note = item.note ?? null;
                const sortOrder = item.sortOrder ?? 0;
                if (Array.isArray(vId)) {
                    for (const subId of vId) {
                        if (subId !== null && subId !== undefined) {
                            flattenedItems.push({ variantId: subId, note, sortOrder });
                        }
                    }
                } else if (vId !== null && vId !== undefined) {
                    flattenedItems.push({ variantId: vId, note, sortOrder });
                }
            }
        }

        const uniqueItemsMap = new Map();
        for (const item of flattenedItems) {
            const key = String(item.variantId);
            if (!uniqueItemsMap.has(key)) {
                uniqueItemsMap.set(key, item);
            }
        }
        const deduplicatedItems = Array.from(uniqueItemsMap.values());

        if (deduplicatedItems.length === 0) {
            return {
                error: 'No valid variantId(s) found in the request. Please ensure each product has a valid variant selected.',
                status: 400
            };
        }

        const transaction = await sequelize.transaction();

        try {
            // Customer Resolution
            const { resolvedCustomerId, resolvedCustomerPhone } = await _resolveOrCreateCustomer(
                { customerId, newCustomer, phoneNumber, customerName },
                brandId,
                staffId,
                isBrandCreator,
                transaction,
                isShareAction
            );

            // Create Catalogue
            const catalogue = await Catalogue.create({
                name: name.trim(),
                customerId: resolvedCustomerId,
                staffId: isBrandCreator ? brandId : staffId,
                brandId,
                storeId: resolvedStoreId,
                note: catalogueNote,
                createdBy: isBrandCreator ? brandId : staffId,
                updatedBy: isBrandCreator ? brandId : staffId,
            }, { transaction });

            // Insert Variants (matching addProduct logic: duplicate skip + rich snapshot)
            const addedItems = [];
            const skippedItems = [];

            for (const item of deduplicatedItems) {
                const { variantId: vId, note, sortOrder } = item;
                const isNumeric = !isNaN(Number(vId));
                const variant = await ProductVariant.findOne({
                    where: {
                        [Op.or]: [
                            ...(isNumeric ? [{ id: Number(vId) }] : []),
                            { variant_id: String(vId) }
                        ]
                    },
                    transaction
                });

                if (!variant) {
                    throw { error: `Variant with ID/variant_id '${vId}' not found`, status: 404 };
                }

                const product = await Product.findOne({
                    where: {
                        id: variant.productId,
                        brandId
                    },
                    transaction
                });

                if (!product) {
                    throw { error: `product not found for variant ID/variant_id '${vId}'`, status: 404 };
                }

                // Reject out-of-stock variants (inventory_quantity must be > 0)
                if (!variant.inventory_quantity || variant.inventory_quantity <= 0) {
                    throw {
                        error: `Cannot create catalogue: Variant "${variant.title || variant.variant_id}" (Product: "${product.title}") is out of stock. Please remove out-of-stock items to create the catalogue.`,
                        status: 400
                    };
                }

                // Prevent duplicate entries in the catalogue
                const existing = await CatalogueProduct.findOne({
                    where: {
                        catalogueId: catalogue.id,
                        productId: product.id,
                        variantId: variant.id
                    },
                    transaction
                });

                if (existing) {
                    skippedItems.push({
                        reason: 'already in catalogue',
                        variantId: variant.id,
                        variantTitle: variant.title || null,
                        productId: product.id,
                        productTitle: product.title || null
                    });
                    continue;
                }

                const createdItem = await CatalogueProduct.create({
                    catalogueId: catalogue.id,
                    productId: product.id,
                    variantId: variant.id,
                    note: note?.trim() || null,
                    sortOrder: sortOrder ?? 0,
                }, { transaction });

                addedItems.push({
                    catalogueProductId: createdItem.id,
                    product: {
                        id: product.id,
                        product_id: product.product_id,
                        title: product.title,
                        body_html: product.body_html,
                        vendorDetails: product.vendorDetails,
                        product_type: product.product_type,
                        handle: product.handle,
                        platform: product.platform,
                        images: product.images,
                        image: product.image,
                        tags: product.tags,
                        status: product.status,
                        inventory_quantity: product.inventory_quantity,
                        inventory_status: product.inventory_status,
                        variant: {
                            id: variant.id,
                            variant_id: variant.variant_id,
                            title: variant.title,
                            description: variant.description,
                            sku: variant.sku,
                            barcode: variant.barcode,
                            size: variant.size,
                            price: variant.price,
                            mrp: variant.mrp,
                            image: variant.image,
                            inventory_quantity: variant.inventory_quantity,
                            inventory_item_id: variant.inventory_item_id,
                            inventory_policy: variant.inventory_policy,
                            inventory_management: variant.inventory_management
                        }
                    },
                    note: createdItem.note ?? null,
                    sortOrder: createdItem.sortOrder ?? 0
                });
            }

            await transaction.commit();
            await _invalidateListCache(brandId);

            // Catalogue create ho gaya — ab plan usage counter +1 badhao
            // (Payment & Billing screen ka "Usage" ab isi count se aata hai).
            await PlanUsageClient.consumeCatalogue(brandId, isBrandCreator ? brandId : staffId);

            const user = await User.findOne({
                where: { id: staffId },
                attributes: ['id', 'name', 'email', 'phone', 'userType']
            });

            const createdBy = user ? {
                id: user.id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                userType: user.userType
            } : null;

            const catalogueJson = catalogue.toJSON();
            delete catalogueJson.staffId;

            const summaryObj = {
                totalAdded: addedItems.length,
                totalSkipped: skippedItems.length
            };

            catalogueJson.items = addedItems;
            catalogueJson.added = addedItems;
            catalogueJson.skipped = skippedItems;
            catalogueJson.summary = summaryObj;
            catalogueJson.createdBy = createdBy;

            return {
                data: catalogueJson,
                meta: { catalogue, resolvedCustomerId, resolvedCustomerPhone }
            };
        } catch (error) {
            await transaction.rollback();
            if (error.error && error.status) {
                return error;
            }
            throw error;
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET ALL
    // ─────────────────────────────────────────────────────────────────────
    static async getAll(req) {
        let { page = 1, limit = 10, customerId, isActive, search } = req.query;
        page = Number(page);
        limit = Number(limit);
        const offset = (page - 1) * limit;
        const { userId, brandId, userType } = req.user;
        if (userType !== 'super_admin' && userType !== 'ens') {
            return {
                error: 'Only Super Admin and ENS users can access this resource.',
                status: 403
            };
        }

        // const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        // const cacheUserScope = isBrandLevel ? 'all' : `user:${userId}`;
        const cacheUserScope = 'all';
        const searchKeyword = typeof search === 'string' ? search.trim() : '';

        const cacheKey = `mgr:catalogues:all:brand:${brandId}:${cacheUserScope}:${page}:${limit}:${customerId || ''}:${isActive ?? ''}:${searchKeyword}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const whereClause = { brandId };
        if (customerId) whereClause.customerId = Number(customerId);
        if (isActive !== undefined) whereClause.isActive = isActive === 'true';
        // if (!isBrandLevel) {
        //     whereClause.createdBy = userId;
        // }

        if (searchKeyword) {
            const searchPattern = `%${searchKeyword}%`;
            whereClause[Op.or] = [
                { name: { [Op.iLike]: searchPattern } },
                { note: { [Op.iLike]: searchPattern } },
                { '$customer.name$': { [Op.iLike]: searchPattern } },
                { '$customer.email$': { [Op.iLike]: searchPattern } },
                { '$customer.phone$': { [Op.iLike]: searchPattern } },
                { '$creator.name$': { [Op.iLike]: searchPattern } },
            ];
        }

        const queryOptions = {
            distinct: true,
            subQuery: false,
            where: whereClause,
            include: [
                {
                    model: CatalogueStore,
                    as: 'assignedStores',
                    attributes: ['id', 'storeId', 'brandId', 'createdBy', 'createdAt'],
                    required: false,
                    include: [
                        {
                            model: Store,
                            as: 'store',
                            attributes: ['id', 'storeCode', 'storeDetails'],
                            required: false,
                        },
                        {
                            model: User,
                            as: 'assignedBy',
                            attributes: ['id', 'name', 'email', 'phone', 'userType'],
                            required: false,
                        }
                    ]
                },
                {
                    model: User,
                    as: 'updater',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: Customer,
                    as: 'customer',
                    attributes: ['id', 'name', 'phone', 'email'],
                },
                {
                    model: User,
                    as: 'staff',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: User,
                    as: 'creator',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                    where: {
                        userType: {
                            [Op.in]: ['super_admin', 'ens']
                        }
                    },
                    required: true
                },
                {
                    model: User,
                    as: 'sharer',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: Store,
                    as: 'store'
                },
                {
                    model: CatalogueProduct,
                    as: 'products',
                    include: [
                        {
                            model: Product, as: 'product', attributes: ['id', ['product_id', 'productId'], 'title', 'image', 'status']
                        },
                        { model: ProductVariant, as: 'variant', attributes: ['id', 'title', 'price', 'mrp', 'image', 'images', 'sku'], required: false },
                    ],
                },
            ],
            order: [['createdAt', 'DESC']],
            limit,
            offset,
        };

        if (searchKeyword) {
            queryOptions.subQuery = false;
        }

        const { count, rows } = await Catalogue.findAndCountAll(queryOptions);

        const formattedRows = rows.map(row => {
            const rowJson = row.toJSON();
            if (rowJson.staff) {
                rowJson.createdBy = rowJson.staff;
                delete rowJson.staff;
            }
            if (rowJson.creator) {
                rowJson.createdBy = rowJson.creator;
                delete rowJson.creator;
            }
            delete rowJson.staffId;

            rowJson.assignedStores = formatAssignedStores(rowJson.assignedStores);

            if (rowJson.products?.length) {
                rowJson.products = rowJson.products.map(item => {
                    const productObj = item.product ? (item.product.toJSON ? item.product.toJSON() : item.product) : null;
                    const variantObj = item.variant ? (item.variant.toJSON ? item.variant.toJSON() : item.variant) : null;
                    return {
                        catalogueProductId: item.id,
                        product: productObj ? {
                            ...productObj,
                            variant: variantObj
                        } : null,
                        note: item.note ?? null,
                        sortOrder: item.sortOrder ?? 0
                    };
                });
            }

            return rowJson;
        });

        const result = {
            totalRecords: count,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            limit,
            data: formattedRows,
        };

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
        return result;
    }

    static async getByStore(req) {
        let { page = 1, limit = 10, customerId, isActive, storeId } = req.query;
        page = Number(page);
        limit = Number(limit);
        const offset = (page - 1) * limit;
        const { userId: staffId, brandId, userType } = req.user;

        // Resolve storeId
        let resolvedStoreId = storeId ? Number(storeId) : null;
        if (!resolvedStoreId) {
            const staffAssignment = await StoreUser.findOne({ where: { userId: staffId } });
            resolvedStoreId = req.user.storeId || staffAssignment?.storeId || null;
        }

        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        const isAdminRole = ['manager'].includes(userType);  // Only manager gets admin-level view
        const cacheUserScope = isBrandLevel ? 'all' : `user:${staffId}`;

        const cacheKey = `mgr:catalogues:store:${brandId}:${resolvedStoreId || 'all'}:${cacheUserScope}:${page}:${limit}:${customerId || ''}:${isActive ?? ''}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const whereClause = { brandId };
        if (resolvedStoreId) {
            whereClause[Op.or] = [
                { storeId: resolvedStoreId },
                { '$assignedStores.storeId$': resolvedStoreId }
            ];
        }
        if (customerId) whereClause.customerId = Number(customerId);
        if (isActive !== undefined) whereClause.isActive = isActive === 'true';

        // Role-based catalogue access
        if (!isBrandLevel) {
            if (isAdminRole) {
                // Admin roles: already filtered by storeId above, see all store catalogues
            } else {
                // Regular staff: see only their own catalogues
                whereClause.createdBy = staffId;
            }
        }

        const { count, rows } = await Catalogue.findAndCountAll({
            distinct: true,
            subQuery: false,
            where: whereClause,
            include: [
                {
                    model: CatalogueStore,
                    as: 'assignedStores',
                    attributes: ['id', 'storeId', 'brandId', 'createdBy', 'createdAt'],
                    required: false,
                    include: [
                        {
                            model: Store,
                            as: 'store',
                            attributes: ['id', 'storeCode', 'storeDetails'],
                            required: false,
                        },
                        {
                            model: User,
                            as: 'assignedBy',
                            attributes: ['id', 'name', 'email', 'phone', 'userType'],
                            required: false,
                        }
                    ]
                },
                {
                    model: Customer,
                    as: 'customer',
                    attributes: ['id', 'name', 'phone', 'email'],
                },
                {
                    model: User,
                    as: 'staff',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: User,
                    as: 'creator',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: User,
                    as: 'sharer',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: Store,
                    as: 'store'
                },
                {
                    model: CatalogueProduct,
                    as: 'products',
                    include: [
                        {
                            model: Product, as: 'product', attributes: ['id', ['product_id', 'productId'], 'title', 'image', 'status']
                        },
                        { model: ProductVariant, as: 'variant', attributes: ['id', 'title', 'price', 'mrp', 'image', 'images', 'sku'], required: false },
                    ],
                },
            ],
            order: [['createdAt', 'DESC']],
            limit,
            offset,
        });

        const formattedRows = rows.map(row => {
            const rowJson = row.toJSON();
            if (rowJson.staff) {
                rowJson.createdBy = rowJson.staff;
                delete rowJson.staff;
            }
            if (rowJson.creator) {
                rowJson.createdBy = rowJson.creator;
                delete rowJson.creator;
            }
            delete rowJson.staffId;

            rowJson.assignedStores = formatAssignedStores(rowJson.assignedStores);

            if (rowJson.products?.length) {
                rowJson.products = rowJson.products.map(item => {
                    const productObj = item.product ? (item.product.toJSON ? item.product.toJSON() : item.product) : null;
                    const variantObj = item.variant ? (item.variant.toJSON ? item.variant.toJSON() : item.variant) : null;
                    return {
                        catalogueProductId: item.id,
                        product: productObj ? {
                            ...productObj,
                            variant: variantObj
                        } : null,
                        note: item.note ?? null,
                        sortOrder: item.sortOrder ?? 0
                    };
                });
            }

            return rowJson;
        });

        const result = {
            totalRecords: count,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            limit,
            data: formattedRows,
        };

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
        return result;
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET BY ID
    // ─────────────────────────────────────────────────────────────────────
    static async getById(id, req) {
        const { brandId } = req.user;

        const cacheKey = `mgr:catalogues:${id}:brand:${brandId}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const catalogue = await Catalogue.findOne({
            where: { id, brandId },
            include: [
                {
                    model: CatalogueStore,
                    as: 'assignedStores',
                    attributes: ['id', 'storeId', 'brandId', 'createdBy', 'createdAt'],
                    required: false,
                    include: [
                        {
                            model: Store,
                            as: 'store',
                            attributes: ['id', 'storeCode', 'storeDetails'],
                            required: false,
                        },
                        {
                            model: User,
                            as: 'assignedBy',
                            attributes: ['id', 'name', 'email', 'phone', 'userType'],
                            required: false,
                        }
                    ]
                },
                {
                    model: User,
                    as: 'updater',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: Customer,
                    as: 'customer',
                    attributes: ['id', 'name', 'phone', 'email', 'address'],
                },
                {
                    model: User,
                    as: 'staff',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: User,
                    as: 'creator',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: User,
                    as: 'sharer',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                },
                {
                    model: Store,
                    as: 'store'
                },
                {
                    model: CatalogueProduct,
                    as: 'products',
                    include: [
                        { model: Product, as: 'product', attributes: ['id', ['product_id', 'productId'], 'title', 'image', 'status'] },
                        { model: ProductVariant, as: 'variant', required: false },
                    ],
                    order: [['sortOrder', 'ASC']],
                },
            ],
        });

        if (catalogue) {
            const catalogueJson = catalogue.toJSON();
            if (catalogueJson.staff) {
                catalogueJson.createdBy = catalogueJson.staff;
                delete catalogueJson.staff;
            }
            if (catalogueJson.creator) {
                catalogueJson.createdBy = catalogueJson.creator;
                delete catalogueJson.creator;
            }
            delete catalogueJson.staffId;

            catalogueJson.assignedStores = formatAssignedStores(catalogueJson.assignedStores);

            if (catalogueJson.products?.length) {
                catalogueJson.products = catalogueJson.products.map(item => {
                    const productObj = item.product ? (item.product.toJSON ? item.product.toJSON() : item.product) : null;
                    const variantObj = item.variant ? (item.variant.toJSON ? item.variant.toJSON() : item.variant) : null;
                    return {
                        catalogueProductId: item.id,
                        product: productObj ? {
                            ...productObj,
                            variant: variantObj
                        } : null,
                        note: item.note ?? null,
                        sortOrder: item.sortOrder ?? 0
                    };
                });
            }

            await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(catalogueJson));
            return catalogueJson;
        }
        return catalogue;
    }

    // ─────────────────────────────────────────────────────────────────────
    // UPDATE
    // ─────────────────────────────────────────────────────────────────────
    static async update(id, body, req) {
        const { userId: staffId, brandId, userType } = req.user;

        const catalogue = await Catalogue.findOne({ where: { id, brandId } });
        if (!catalogue) return { error: 'Catalogue not found or access denied', status: 404 };

        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        // if (!isBrandLevel) {
        //     const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
        //     if (catalogue.storeId !== null && !assignedStoreIds.includes(catalogue.storeId)) {
        //         return { error: 'Access denied: Catalogue belongs to another store', status: 403 };
        //     }
        // }

        if (!isBrandLevel) {
            if (String(catalogue.createdBy) !== String(staffId)) {
                return {
                    error: 'Access denied: You can only update catalogues created by you',
                    status: 403
                };
            }
        }

        const {
            name,
            isActive,
            customNote,
            customerId,
            noteId,
            addVariants,
            addItems,
            removeVariants,
            removeItems
        } = body;

        if (noteId !== undefined && customNote !== undefined) {
            return { error: 'Both noteId and customNote cannot be provided', status: 400 };
        }

        const noteConfig = await NoteConfiguration.findOne({ where: { brandId } });
        const isNoteEditable = noteConfig ? noteConfig.isNoteEditable : false;
        if (customNote?.trim() && !isNoteEditable) {
            const matchesDefault = await CatalogueNote.findOne({
                where: { brandId, content: customNote.trim() }
            });
            if (!matchesDefault) {
                return { error: 'Custom notes are disabled. You can only select from pre-defined default notes.', status: 400 };
            }
        }

        // Rename pe bhi wahi rule jo create pe lagta hai — ek store ke andar
        // do catalogue ka naam same nahi ho sakta. Khud ko compare se bahar
        // rakhte hain (Op.ne), warna sirf case badalne ya wahi naam dobara
        // bhejne pe bhi apna hi record duplicate ban jaata.
        if (name !== undefined) {
            if (!name?.trim()) return { error: 'Catalogue name is required', status: 400 };
            const duplicateName = await Catalogue.findOne({
                where: {
                    id: { [Op.ne]: catalogue.id },
                    brandId,
                    storeId: catalogue.storeId,
                    [Op.and]: sequelize.where(
                        sequelize.fn('lower', sequelize.col('name')),
                        name.trim().toLowerCase()
                    ),
                },
                attributes: ['id', 'name'],
            });
            if (duplicateName) {
                const scopeLabel = catalogue.storeId ? 'in this store' : 'for this brand';
                return {
                    error: `A catalogue named '${duplicateName.name}' already exists ${scopeLabel}. Please choose a different name.`,
                    status: 409,
                };
            }
        }
        const updateData = { updatedBy: staffId };
        if (name !== undefined) updateData.name = name.trim();
        if (isActive !== undefined) updateData.isActive = isActive;

        let resolvedNote = undefined;
        if (customNote !== undefined && customNote !== null) {
            resolvedNote = customNote.trim();
        } else if (noteId !== undefined && noteId !== null) {
            const selectedNote = await CatalogueNote.findOne({
                where: { id: noteId, brandId },
            });
            if (!selectedNote) return { error: `Note with id '${noteId}' not found`, status: 404 };
            resolvedNote = selectedNote.content;
        } else if (customNote === null || noteId === null) {
            resolvedNote = null;
        }

        if (resolvedNote !== undefined) {
            updateData.note = resolvedNote;
        }

        const transaction = await sequelize.transaction();

        let uploadedPdfUrl = null;

        try {
            // PDF UPDATE - NEW FUNCTIONALITY
            if (req?.file) {
                try {
                    const cloudRes = await uploadToCloudinary(req.file.buffer, 'catalogues');
                    uploadedPdfUrl = cloudRes?.secure_url || cloudRes?.url;
                    if (!uploadedPdfUrl) {
                        throw new Error('No URL returned from Cloudinary');
                    }
                    updateData.pdfUrl = uploadedPdfUrl;
                } catch (err) {
                    console.error('[Cloudinary PDF Upload Error on Update]', err);
                    if (!transaction.finished) await transaction.rollback();
                    return { error: 'Failed to upload PDF catalogue to Cloudinary', status: 500 };
                }
            }
            // END PDF UPDATE - NEW FUNCTIONALITY

            if (customerId !== undefined) {
                if (customerId !== null) {
                    const customer = await Customer.findOne({
                        where: { id: customerId, brandId, isActive: true },
                        transaction
                    });
                    if (!customer) {
                        await transaction.rollback();
                        if (uploadedPdfUrl) {
                            await deleteFromCloudinary(uploadedPdfUrl).catch((cleanupErr) => {
                                console.error('[New PDF Cleanup Error on Update]', cleanupErr.message);
                            });
                        }
                        return { error: 'Customer not found or access denied', status: 404 };
                    }
                    updateData.customerId = customer.id;
                } else {
                    updateData.customerId = null;
                }
            }

            await Catalogue.update(updateData, { where: { id }, transaction });

            // Handle variant additions if addVariants / addItems provided in payload
            let addResult = null;
            const variantsToAdd = addVariants || addItems;
            if (variantsToAdd && (Array.isArray(variantsToAdd) || (typeof variantsToAdd === 'object' && Object.keys(variantsToAdd).length > 0))) {
                addResult = await CatalogueService.addProduct(id, variantsToAdd, req, { transaction });
                if (addResult.error) {
                    if (!transaction.finished) await transaction.rollback();
                    if (uploadedPdfUrl) {
                        await deleteFromCloudinary(uploadedPdfUrl).catch((cleanupErr) => {
                            console.error('[New PDF Cleanup Error on Update]', cleanupErr.message);
                        });
                    }
                    return addResult;
                }
            }

            // Handle variant removals if removeVariants / removeItems provided in payload
            let removeResult = null;
            const variantsToRemove = removeVariants || removeItems;
            if (variantsToRemove && (Array.isArray(variantsToRemove) || (typeof variantsToRemove === 'object' && Object.keys(variantsToRemove).length > 0))) {
                removeResult = await CatalogueService.removeProduct(id, { variants: variantsToRemove }, req, { transaction });
                if (removeResult.error) {
                    if (!transaction.finished) await transaction.rollback();
                    if (uploadedPdfUrl) {
                        await deleteFromCloudinary(uploadedPdfUrl).catch((cleanupErr) => {
                            console.error('[New PDF Cleanup Error on Update]', cleanupErr.message);
                        });
                    }
                    return removeResult;
                }
            }

            await transaction.commit();

            // Clean up old Cloudinary PDF in background if replaced with a new one
            const oldPdfUrl = catalogue.pdfUrl;
            if (req?.file && oldPdfUrl && oldPdfUrl !== updateData.pdfUrl) {
                await deleteFromCloudinary(oldPdfUrl).catch((err) => {
                    console.error('[Old PDF Cleanup Error]', err.message);
                });
            }

            await _invalidateOneCache(id);
            await _invalidateListCache(brandId);

            const updated = await CatalogueService.getById(id, req);
            const updatedJson = typeof updated?.toJSON === 'function' ? updated.toJSON() : (updated || {});

            if (addResult?.data) {
                updatedJson.added = addResult.data.added;
                updatedJson.skipped = addResult.data.skipped;
                updatedJson.summary = addResult.data.summary;
            }

            if (removeResult?.data) {
                updatedJson.removed = removeResult.data.removed;
                updatedJson.removedSummary = removeResult.data.summary;
            }

            return { data: updatedJson };
        } catch (error) {
            if (!transaction.finished) await transaction.rollback();
            if (uploadedPdfUrl) {
                await deleteFromCloudinary(uploadedPdfUrl).catch((cleanupErr) => {
                    console.error('[New PDF Cleanup Error on Update]', cleanupErr.message);
                });
            }
            if (error.error && error.status) {
                return error;
            }
            throw error;
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // DELETE (hard)
    // ─────────────────────────────────────────────────────────────────────
    static async delete(id, req) {
        const { userId: staffId, brandId, userType } = req.user;

        const catalogue = await Catalogue.findOne({ where: { id, brandId } });
        if (!catalogue) return { error: 'Catalogue not found or access denied', status: 404 };

        // // Check if catalogue is assigned to any campaign and fetch real campaign names
        // const assignedMappings = await CampaignCatalogue.findAll({
        //     where: { catalogueId: id },
        //     include: [{ model: Campaign, as: 'campaign', attributes: ['id', 'campaignName'] }]
        // });
        // const legacyCampaigns = await Campaign.findAll({
        //     where: { catalogueId: id },
        //     attributes: ['id', 'campaignName']
        // });

        // const campaignNames = [
        //     ...assignedMappings.map(m => m.campaign?.campaignName).filter(Boolean),
        //     ...legacyCampaigns.map(c => c.campaignName).filter(Boolean)
        // ];
        // const uniqueCampaignNames = [...new Set(campaignNames)];

        // if (uniqueCampaignNames.length > 0) {
        //     const namesStr = uniqueCampaignNames.map(n => `'${n}'`).join(', ');
        //     return {
        //         error: `Catalogue '${catalogue.name || id}' is currently assigned to campaign ${namesStr} and cannot be deleted. Please remove it from the campaign first.`,
        //         status: 400
        //     };
        // }

        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        // if (!isBrandLevel) {
        //     const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
        //     if (catalogue.storeId !== null && !assignedStoreIds.includes(catalogue.storeId)) {
        //         return { error: 'Access denied: Catalogue belongs to another store', status: 403 };
        //     }
        // }

        if (!isBrandLevel) {
            if (String(catalogue.createdBy) !== String(staffId)) {
                return {
                    error: 'Access denied: You can only delete catalogues created by you',
                    status: 403
                };
            }
        }

        const oldPdfUrl = catalogue.pdfUrl;
        await Catalogue.destroy({ where: { id } });

        if (oldPdfUrl) {
            await deleteFromCloudinary(oldPdfUrl).catch(() => { });
        }

        await _invalidateOneCache(id);
        await _invalidateListCache(brandId);

        // Catalogue delete ho gaya — ek plan usage slot free karo.
        await PlanUsageClient.releaseCatalogue(brandId);

        const user = await User.findOne({
            where: { id: staffId },
            attributes: ['id', 'name', 'email', 'phone', 'userType']
        });

        return {
            data: {
                deletedBy: user ? {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    phone: user.phone,
                    userType: user.userType
                } : null
            }
        };
    }

    static async addProduct(catalogueId, body, req, options = {}) {
        const { userId: staffId, brandId, userType } = req.user;
        const isInternalTx = !options.transaction;
        const transaction = options.transaction || await sequelize.transaction();

        // Verify catalogue ownership at brand level
        const catalogue = await Catalogue.findOne({
            where: { id: catalogueId, brandId },
            transaction
        });
        if (!catalogue) {
            if (isInternalTx) await transaction.rollback();
            return { error: 'Catalogue not found or access denied', status: 404 };
        }

        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        if (!isBrandLevel) {
            const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
            if (catalogue.storeId !== null && !assignedStoreIds.includes(catalogue.storeId)) {
                return { error: 'Access denied: Catalogue belongs to another store', status: 403 };
            }
        }

        // Parse input to extract variants to add
        let rawItems = [];
        if (Array.isArray(body)) {
            rawItems = body;
        } else if (body && typeof body === 'object') {
            if (Array.isArray(body.variants)) {
                rawItems = body.variants;
            } else if (Array.isArray(body.variantId)) {
                rawItems = body.variantId.map(id => ({ variantId: id, note: body.note, sortOrder: body.sortOrder }));
            } else if (Array.isArray(body.variantIds)) {
                rawItems = body.variantIds.map(id => ({ variantId: id, note: body.note, sortOrder: body.sortOrder }));

            } else {
                rawItems = [body];
            }
        }

        // Flatten to objects containing variantId, note, and sortOrder
        const flattenedItems = [];
        for (const item of rawItems) {
            if (item === null || item === undefined) continue;

            if (typeof item === 'number' || typeof item === 'string') {
                flattenedItems.push({
                    variantId: item,
                    note: null,
                    sortOrder: 0
                });
            } else if (typeof item === 'object') {
                const vId = item.variantId ?? item.variant_id ?? item.variantIds ?? item.id;
                const note = item.note ?? null;
                const sortOrder = item.sortOrder ?? 0;

                if (Array.isArray(vId)) {
                    for (const subId of vId) {
                        if (subId !== null && subId !== undefined) {
                            flattenedItems.push({
                                variantId: subId,
                                note,
                                sortOrder
                            });
                        }
                    }
                } else if (vId !== null && vId !== undefined) {
                    flattenedItems.push({
                        variantId: vId,
                        note,
                        sortOrder
                    });
                }
            }
        }

        if (flattenedItems.length === 0) {
            return { error: 'No valid variantId(s) found in the request', status: 400 };
        }

        // Deduplicate input items by variantId
        const uniqueItemsMap = new Map();
        for (const item of flattenedItems) {
            const key = String(item.variantId);
            if (!uniqueItemsMap.has(key)) {
                uniqueItemsMap.set(key, item);
            }
        }
        const deduplicatedItems = Array.from(uniqueItemsMap.values());

        const noteConfig = await NoteConfiguration.findOne({ where: { brandId } });
        const isNoteEditable = noteConfig ? noteConfig.isNoteEditable : false;
        if (!isNoteEditable) {
            for (const item of deduplicatedItems) {
                if (item.note?.trim()) {
                    const matchesDefault = await CatalogueNote.findOne({
                        where: { brandId, content: item.note.trim() }
                    });
                    if (!matchesDefault) {
                        return { error: 'Custom notes are disabled. You can only select from pre-defined default notes.', status: 400 };
                    }
                }
            }
        }

        const addedItems = [];
        const skippedItems = [];

        try {
            for (const item of deduplicatedItems) {
                const { variantId: vId, note, sortOrder } = item;

                // 1. Validate Variant exists
                const isNumeric = !isNaN(Number(vId));
                const variant = await ProductVariant.findOne({
                    where: {
                        [Op.or]: [
                            ...(isNumeric ? [{ id: Number(vId) }] : []),
                            { variant_id: String(vId) }
                        ]
                    },
                    transaction
                });

                if (!variant) {
                    throw { error: `Variant with ID/variant_id '${vId}' not found`, status: 404 };
                }

                // ── Inventory check ───────────────────────────────────────────
                // Variant ki inventory 0 ya usse kam hai to catalogue mein add nahi hogi.
                const qty = variant.inventory_quantity ?? 0;
                if (qty <= 0) {
                    throw {
                        error: `Variant ${variant.variant_id || variant.id} is out of stock and cannot be added to the catalogue.`,
                        status: 400
                    };
                }

                const product = await Product.findOne({
                    where: {
                        id: variant.productId,
                        brandId
                    },
                    transaction
                });

                if (!product) {
                    throw { error: `product not found for variant ID/variant_id '${vId}'`, status: 404 };
                }

                const existing = await CatalogueProduct.findOne({
                    where: {
                        catalogueId,
                        productId: product.id,
                        variantId: variant.id
                    },
                    transaction
                });

                if (existing) {
                    skippedItems.push({
                        reason: 'already in catalogue',
                        variantId: variant.id,
                        variantTitle: variant.title || null,
                        productId: product.id,
                        productTitle: product.title || null
                    });
                    continue;
                }

                // 5. Store BOTH productId and variantId
                const created = await CatalogueProduct.create({
                    catalogueId,
                    productId: product.id,
                    variantId: variant.id,
                    note: note?.trim() || null,
                    sortOrder: sortOrder ?? 0
                }, { transaction });

                // 6. Return complete Product and Variant details using toJSON()
                addedItems.push({
                    catalogueProductId: created.id,
                    product: {
                        id: product.id,
                        product_id: product.product_id,
                        title: product.title,
                        body_html: product.body_html,
                        vendorDetails: product.vendorDetails,
                        product_type: product.product_type,
                        handle: product.handle,
                        platform: product.platform,
                        images: product.images,
                        image: product.image,
                        tags: product.tags,
                        status: product.status,
                        inventory_quantity: product.inventory_quantity,
                        inventory_status: product.inventory_status,
                        variant: {
                            id: variant.id,
                            variant_id: variant.variant_id,
                            title: variant.title,
                            description: variant.description,
                            sku: variant.sku,
                            barcode: variant.barcode,
                            size: variant.size,
                            price: variant.price,
                            mrp: variant.mrp,
                            image: variant.image,
                            inventory_quantity: variant.inventory_quantity,
                            inventory_item_id: variant.inventory_item_id,
                            inventory_policy: variant.inventory_policy,
                            inventory_management: variant.inventory_management
                        }
                    },
                    note: created.note,
                    sortOrder: created.sortOrder
                });
            }

            if (isInternalTx) {
                await transaction.commit();
                await _invalidateOneCache(catalogueId);
                await _invalidateListCache(brandId);
            }

            // Audit user information
            const user = await User.findOne({
                where: { id: staffId },
                attributes: ['id', 'name', 'email', 'phone', 'userType'],
            });

            return {
                data: {
                    added: addedItems,
                    skipped: skippedItems,
                    summary: {
                        totalAdded: addedItems.length,
                        totalSkipped: skippedItems.length
                    },
                    addedBy: user ? {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        phone: user.phone,
                        userType: user.userType
                    } : null
                }
            };
        } catch (error) {
            if (isInternalTx && transaction && !transaction.finished) {
                await transaction.rollback().catch(() => { });
            }
            if (error.error && error.status) {
                return error;
            }
            throw error;
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // REMOVE PRODUCT FROM CATALOGUE
    // ─────────────────────────────────────────────────────────────────────
    static async removeProduct(catalogueId, body, req, options = {}) {
        const { userId: staffId, brandId, userType } = req.user;
        const isInternalTx = !options.transaction;
        const transaction = options.transaction || await sequelize.transaction();

        // Verify catalogue ownership at brand level
        const catalogue = await Catalogue.findOne({
            where: { id: catalogueId, brandId },
            transaction
        });
        if (!catalogue) {
            if (isInternalTx) await transaction.rollback();
            return { error: 'Catalogue not found or access denied', status: 404 };
        }

        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        if (!isBrandLevel) {
            const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
            if (catalogue.storeId !== null && !assignedStoreIds.includes(catalogue.storeId)) {
                return { error: 'Access denied: Catalogue belongs to another store', status: 403 };
            }
        }

        // Parse input to extract variants to remove
        let rawItems = [];
        if (Array.isArray(body)) {
            rawItems = body;
        } else if (body && typeof body === 'object') {
            if (Array.isArray(body.variants)) {
                rawItems = body.variants;
            } else if (Array.isArray(body.variantId)) {
                rawItems = body.variantId.map(id => ({ variantId: id }));
            } else if (Array.isArray(body.variantIds)) {
                rawItems = body.variantIds.map(id => ({ variantId: id }));
            } else {
                rawItems = [body];
            }
        }

        // Flatten to objects containing variantId
        const flattenedItems = [];
        for (const item of rawItems) {
            if (item === null || item === undefined) continue;

            if (typeof item === 'number' || typeof item === 'string') {
                flattenedItems.push({
                    variantId: item
                });
            } else if (typeof item === 'object') {
                const vId = item.variantId ?? item.variant_id ?? item.variantIds ?? item.id;

                if (Array.isArray(vId)) {
                    for (const subId of vId) {
                        if (subId !== null && subId !== undefined) {
                            flattenedItems.push({
                                variantId: subId
                            });
                        }
                    }
                } else if (vId !== null && vId !== undefined) {
                    flattenedItems.push({
                        variantId: vId
                    });
                }
            }
        }

        if (flattenedItems.length === 0) {
            return { error: 'No valid variantId(s) found in the request', status: 400 };
        }

        // Deduplicate input items by variantId
        const uniqueItemsMap = new Map();
        for (const item of flattenedItems) {
            const key = String(item.variantId);
            if (!uniqueItemsMap.has(key)) {
                uniqueItemsMap.set(key, item);
            }
        }
        const deduplicatedItems = Array.from(uniqueItemsMap.values());

        const removedItems = [];
        const skippedItems = [];

        try {
            for (const item of deduplicatedItems) {
                const { variantId: vId } = item;

                // 1. Validate Variant exists
                const isNumeric = !isNaN(Number(vId));
                const variant = await ProductVariant.findOne({
                    where: {
                        [Op.or]: [
                            ...(isNumeric ? [{ id: Number(vId) }] : []),
                            { variant_id: String(vId) }
                        ]
                    },
                    transaction
                });

                if (!variant) {
                    skippedItems.push({
                        variantId: vId,
                        reason: 'Not found in catalogue'
                    });
                    continue;
                }

                // 2. Validate Parent Product exists and belongs to brand
                const product = await Product.findOne({
                    where: {
                        id: variant.productId,
                        brandId
                    },
                    transaction
                });

                if (!product) {
                    skippedItems.push({
                        variantId: vId,
                        reason: 'Not found in catalogue'
                    });
                    continue;
                }

                // 3. Find in CatalogueProduct
                const existing = await CatalogueProduct.findOne({
                    where: {
                        catalogueId,
                        productId: product.id,
                        variantId: variant.id
                    },
                    transaction
                });

                if (!existing) {
                    skippedItems.push({
                        variantId: vId,
                        reason: 'Not found in catalogue'
                    });
                    continue;
                }

                // 4. Delete from CatalogueProduct using catalogueId, productId, variantId
                await CatalogueProduct.destroy({
                    where: {
                        catalogueId,
                        productId: product.id,
                        variantId: variant.id
                    },
                    transaction
                });

                removedItems.push({
                    catalogueProductId: existing.id,
                    product: {
                        id: product.id,
                        product_id: product.product_id,
                        title: product.title,
                        body_html: product.body_html,
                        vendorDetails: product.vendorDetails,
                        product_type: product.product_type,
                        handle: product.handle,
                        platform: product.platform,
                        images: product.images,
                        image: product.image,
                        tags: product.tags,
                        status: product.status,
                        inventory_quantity: product.inventory_quantity,
                        inventory_status: product.inventory_status,
                        variant: {
                            id: variant.id,
                            variant_id: variant.variant_id,
                            title: variant.title,
                            description: variant.description,
                            sku: variant.sku,
                            barcode: variant.barcode,
                            size: variant.size,
                            price: variant.price,
                            mrp: variant.mrp,
                            image: variant.image,
                            inventory_quantity: variant.inventory_quantity,
                            inventory_item_id: variant.inventory_item_id,
                            inventory_policy: variant.inventory_policy,
                            inventory_management: variant.inventory_management
                        }
                    }
                });
            }

            if (isInternalTx) {
                await transaction.commit();
                await _invalidateOneCache(catalogueId);
                await _invalidateListCache(brandId);
            }

            // Audit user information
            const user = await User.findOne({
                where: { id: staffId },
                attributes: ['id', 'name', 'email', 'phone', 'userType'],
            });

            return {
                data: {
                    removed: removedItems,
                    skipped: skippedItems,
                    summary: {
                        totalRemoved: removedItems.length,
                        totalSkipped: skippedItems.length
                    },
                    removedBy: user ? {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        phone: user.phone,
                        userType: user.userType
                    } : null
                }
            };
        } catch (error) {
            if (isInternalTx && transaction && !transaction.finished) {
                await transaction.rollback().catch(() => { });
            }
            if (error.error && error.status) {
                return error;
            }
            throw error;
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // SHARE
    // ─────────────────────────────────────────────────────────────────────
    static async share(catalogueId, req, uploadedFile = null, options = {}) {
        const { userId: staffId, brandId, userType } = req.user;

        const catalogue = await Catalogue.findOne({
            where: { id: catalogueId, brandId },
        });
        if (!catalogue) return { error: 'Catalogue not found or access denied', status: 404 };

        if (!catalogue.isActive) {
            return { error: 'Inactive catalogue cannot be shared', status: 400 };
        }

        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        if (!isBrandLevel) {
            const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
            if (catalogue.storeId !== null && !assignedStoreIds.includes(catalogue.storeId)) {
                return { error: 'Access denied: Catalogue belongs to another store', status: 403 };
            }
        }

        if (!catalogue.customerId) {
            return { error: 'Customer is not found in this catalogue, cannot share', status: 400 };
        }

        const productCount = await CatalogueProduct.count({ where: { catalogueId } });
        if (productCount === 0) {
            return { error: 'Catalogue has no products. Please add products first.', status: 400 };
        }

        // ── Phone number — MANDATORY ────────────────────────────────────────
        // const phoneNumber = options?.phoneNumber || req.body?.phoneNumber;
        // if (!phoneNumber) {
        //     return { error: 'phoneNumber is required', status: 400 };
        // }
        const customer = await Customer.findOne({
            where: {
                id: catalogue.customerId,
                brandId
            }
        });

        if (!customer) {
            return {
                error: 'Customer not found',
                status: 404
            };
        }

        const phoneNumber =
            options?.phoneNumber ||
            req.body?.phoneNumber ||
            customer.phone;

        if (!phoneNumber) {
            return {
                error: 'Customer phone number not found',
                status: 400
            };
        }


        const { neverExpires, expiresAt } = req.body;
        if (neverExpires !== undefined && expiresAt !== undefined) {
            return { error: 'Both neverExpires and expiresAt cannot be provided', status: 400 };
        }
        let parsedExpiryTime = null;
        if (expiresAt) {
            const expiresAtStr = String(expiresAt).trim();
            // Check if it has a timezone offset/specifier (e.g. Z or +05:30)
            const hasTimezone = expiresAtStr.endsWith('Z') || expiresAtStr.includes('+') || /-\d{2}:?\d{2}$/.test(expiresAtStr);

            if (hasTimezone) {
                // If it already specifies a timezone, parse directly (the offset is respected)
                parsedExpiryTime = new Date(expiresAtStr);
            } else {
                // If no timezone specifier is present, default to IST (+05:30)
                parsedExpiryTime = new Date(`${expiresAtStr}+05:30`);
            }

            if (isNaN(parsedExpiryTime.getTime())) {
                return { error: 'Invalid expiresAt format. Please send ISO datetime', status: 400 };
            }
            if (parsedExpiryTime <= new Date()) {
                return { error: 'expiresAt cannot be a past date', status: 400 };
            }
        }
        const cleanPhone = String(phoneNumber).replace(/\D/g, '');
        if (cleanPhone.length < 7) {
            return { error: 'Invalid phone number', status: 400 };
        }

        // ✅ NAYA — phoneNumber se customer dhundo — multiple formats try karo
        let customerId = catalogue.customerId;
        let resolvedCustomer = null;
        const last10 = cleanPhone.slice(-10);
        const with91 = `91${last10}`;  // ✅ For WhatsApp (consistent format)
        const withPlus91 = `+91${last10}`;  // 👈 yahi format DB mein hai

        if (!customerId) {

            const customer = await Customer.findOne({
                where: {
                    brandId,
                    phone: { [Op.in]: [cleanPhone, last10, with91, withPlus91] }, // 👈 +91 bhi add
                },
            });

            if (!customer) {
                return {
                    error: `customer with this phone number is not found.`,
                    status: 400,
                };
            }
            customerId = customer.id;
            resolvedCustomer = customer;

        } else {
            const customer = await Customer.findOne({
                where: { id: customerId, brandId }
            });
            if (!customer) {
                return {
                    error: `customer with this phone number is not found.`,
                    status: 400,
                };
            }

            const cleanPassedLast10 = cleanPhone.slice(-10);
            const cleanCustomerPhone = String(customer.phone || '').replace(/\D/g, '');
            const cleanCustomerLast10 = cleanCustomerPhone.slice(-10);

            if (cleanPassedLast10 !== cleanCustomerLast10) {
                return {
                    error: `Passed phone number does not match the customer phone`,
                    status: 400,
                };
            }
            resolvedCustomer = customer;
        }

        // ✅ Customer ka persistent token nikaalo — cart/wishlist/order ke liye
        // (resolvedCustomer upar dono branches mein already set ho chuka hai)

        // agar pehle se token hai toh wahi use karo, naya mat banao
        const shareToken = catalogue.shareToken || uuidv4();

        const hasExpiryInfo = neverExpires !== undefined || expiresAt !== undefined;
        const needsUpdate = !catalogue.shareToken || hasExpiryInfo;

        let updateFields = {
            sharedBy: staffId,
            sharedAt: new Date(),
            updatedBy: staffId
        };

        if (customerId !== catalogue.customerId) {
            updateFields.customerId = customerId;
        }

        if (!catalogue.shareToken) {
            updateFields.shareToken = shareToken;
        }

        if (needsUpdate) {
            if (neverExpires === true) {
                updateFields.shareTokenNeverExpires = true;
                updateFields.shareTokenExpiresAt = null;
            } else if (expiresAt) {
                updateFields.shareTokenNeverExpires = false;
                updateFields.shareTokenExpiresAt = parsedExpiryTime;
            } else {
                updateFields.shareTokenNeverExpires = true;
                updateFields.shareTokenExpiresAt = null;
            }
        }

        // ── Step 1: Upload PDF if provided ──────────────────────────────────
        let uploadedPdfUrl = null;
        if (uploadedFile) {
            try {
                const cloudRes = await uploadToCloudinary(uploadedFile.buffer, 'catalogues');
                uploadedPdfUrl = cloudRes?.secure_url || cloudRes?.url;
                if (!uploadedPdfUrl) {
                    throw new Error('No URL returned from Cloudinary');
                }
                updateFields.pdfUrl = uploadedPdfUrl;
            } catch (err) {
                console.error('[Cloudinary PDF Upload Error on Share]', err);
                return { error: 'Failed to upload PDF catalogue to Cloudinary', status: 500 };
            }
        }

        // ── Step 2: Atomic DB Transaction ───────────────────────────────────
        const transaction = await sequelize.transaction();
        try {
            await Catalogue.update(
                updateFields,
                { where: { id: catalogueId, brandId }, transaction }
            );

            await transaction.commit();

            // ── Step 3: Post-Commit Old PDF Cleanup ──────────────────────────
            const oldPdfUrl = catalogue.pdfUrl;
            if (uploadedPdfUrl && oldPdfUrl && oldPdfUrl !== uploadedPdfUrl) {
                await deleteFromCloudinary(oldPdfUrl).catch((err) => {
                    console.error('[Old PDF Cleanup Error on Share]', err.message);
                });
            }

            await _invalidateOneCache(catalogueId);
            await _invalidateListCache(brandId);

            const redisClient = await getRedisClient();
            await redisClient.del(`mgr:catalogues:token:${shareToken}`);

            Object.assign(catalogue, updateFields);
        } catch (error) {
            if (!transaction.finished) await transaction.rollback();
            if (uploadedPdfUrl) {
                await deleteFromCloudinary(uploadedPdfUrl).catch((cleanupErr) => {
                    console.error('[New PDF Cleanup Error on Share]', cleanupErr.message);
                });
            }
            console.error('[Share DB Update Error]', error);
            return { error: error.message || 'Failed to share catalogue', status: 500 };
        }

        const baseUrl = process.env.MICROSITE_BASE_URL || 'https://yoursite.com';
        // ✅ FIXED: Only use shareToken in URL — it already identifies customer via catalogue.customerId
        // customerToken returned separately if frontend needs it for cart/wishlist operations
        const shareUrl = `${baseUrl}/?token=${shareToken}`;
        const pdfDownloadUrl = uploadedPdfUrl || catalogue.pdfUrl || null;

        const waText = pdfDownloadUrl
            ? `Hi! Aapke liye ek special catalogue ready hai: ${shareUrl}\n📄 PDF Download: ${pdfDownloadUrl}`
            : `Hi! Aapke liye ek special catalogue ready hai: ${shareUrl}`;

        return {
            data: {
                shareUrl,
                shareToken,
                catalogueId,
                catalogueName: catalogue.name,
                customerId,
                neverExpires: catalogue.shareTokenNeverExpires,
                expiresAt: toISTString(catalogue.shareTokenExpiresAt),
                ...(pdfDownloadUrl && { pdfDownloadUrl }),
                whatsappUrl: `https://wa.me/${with91}?text=${encodeURIComponent(waText)}`,
            },
        };
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET BY TOKEN — microsite ke liye, no auth
    // Token se seedha fetch — Redis mein token-based cache
    // ─────────────────────────────────────────────────────────────────────
    static async getByToken(token, req = null) {
        if (!token) return { error: 'Token is required', status: 400 };

        const cacheKey = `mgr:catalogues:token:${token}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');

        let resultData = null;
        if (cached) {
            resultData = JSON.parse(cached);
        } else {

            const catalogue = await Catalogue.findOne({
                where: { shareToken: token, isActive: true },
                include: [
                    {
                        model: Customer,
                        as: 'customer',
                        attributes: ['id', 'name', 'phone', 'email', 'token'], // 👈 CHANGE: token attribute add kiya
                    },
                    {
                        model: Store,
                        as: 'store'
                    },
                    {
                        model: CatalogueStore,
                        as: 'assignedStores',
                        attributes: ['id', 'storeId', 'brandId', 'createdAt'],
                        required: false,
                        include: [
                            {
                                model: Store,
                                as: 'store',
                                required: false,
                            }
                        ]
                    },
                    {
                        model: User,
                        as: 'creator',
                        attributes: ['id', 'name', 'email', 'phone', 'userType'],
                    },
                    {
                        model: User,
                        as: 'sharer',
                        attributes: ['id', 'name', 'email', 'phone', 'userType'],
                    },
                    {
                        model: CatalogueProduct,
                        as: 'products',
                        include: [
                            {
                                model: Product,
                                as: 'product',
                                attributes: ['id', 'product_id', 'title', 'image', 'images', 'body_html', 'product_type', 'tags'],
                            },
                            {
                                model: ProductVariant,
                                as: 'variant', //selected variant
                                attributes: [
                                    'id', 'variant_id', 'title', 'description', 'sku', 'barcode',
                                    'size', 'price', 'mrp', 'image', 'images',
                                    'inventory_quantity', 'inventory_item_id',
                                    'inventory_policy', 'inventory_management'
                                ],
                                required: false,
                            },
                        ],
                        order: [['sortOrder', 'ASC']],
                    },
                ],
            });

            if (!catalogue) return { error: 'Invalid or expired link', status: 404 };

            // Staff details +  assigned stores
            const staff = await User.findOne({
                where: { id: catalogue.staffId },
                attributes: ['id', 'name', 'email', 'phone', 'userType', 'brandId'],
            });

            let stores = [];
            if (staff) {
                const userAssignments = await StoreUser.findAll({ where: { userId: staff.id } });
                const assignedStoreIds = userAssignments.map(a => a.storeId);
                stores = await Store.findAll({
                    where: {
                        brandId: catalogue.brandId,
                        id: { [Op.in]: assignedStoreIds }
                    },
                    attributes: ['id', 'storeCode', 'storeDetails'],
                });
            }

            const catalogueJson = catalogue.toJSON();

            // If catalogue.store is null (e.g. SuperAdmin created at brand level), fallback to assigned store
            if (!catalogueJson.store && catalogueJson.assignedStores?.length > 0) {
                catalogueJson.store = catalogueJson.assignedStores[0].store || null;
                if (catalogueJson.store?.id) {
                    catalogueJson.storeId = catalogueJson.store.id;
                }
            }

            // Fetch brand settings
            const brandSetting = await BrandSetting.findOne({
                where: { brandId: catalogue.brandId },
                attributes: ['brandName', 'siteLogoUrl', 'siteTitle', 'faviconUrl']
            });

            // Fetch microsite configuration for payment options
            const micrositeConfig = await MicrositeConfig.findOne({
                where: { brandId: catalogue.brandId },
                attributes: ['full_payment_enabled', 'partial_payment_enabled']
            });

            // ✅ Format products list: return flattened merged object directly inside products array
            if (catalogueJson.products?.length) {
                catalogueJson.products = catalogueJson.products
                    .map((item) => {
                        const productObj = item.product ? (item.product.toJSON ? item.product.toJSON() : item.product) : null;
                        const variantObj = item.variant ? (item.variant.toJSON ? item.variant.toJSON() : item.variant) : null;

                        if (!productObj) return null;

                        const flattenedProduct = {
                            ...productObj,
                            ...(variantObj || {}),
                            title: variantObj?.title || productObj?.title || null,
                            description: variantObj?.description || productObj?.body_html || null,
                            // 
                            
//    image: variantObj?.image || null,
//                             images: Array.isArray(variantObj?.images) ? variantObj.images : null,

                            //
                            image: variantObj?.image || productObj?.image || null,
                            images: variantObj?.images || productObj?.images || null,
                        };
                        delete flattenedProduct.variant;

                        return flattenedProduct;
                    })
                    .filter(Boolean);
            }

            if (catalogueJson.staff) {
                delete catalogueJson.staff;
            }
            const creatorObj = catalogueJson.creator || (staff ? {
                id: staff.id,
                name: staff.name,
                email: staff.email,
                phone: staff.phone,
                userType: staff.userType
            } : null);

            if (catalogueJson.creator) {
                delete catalogueJson.creator;
            }
            delete catalogueJson.staffId;
            if (catalogueJson.shareTokenExpiresAt) {
                catalogueJson.shareTokenExpiresAt = toISTString(catalogueJson.shareTokenExpiresAt);
            }

            const result = {
                ...catalogueJson,
                brandDetails: brandSetting ? {
                    brandName: brandSetting.brandName,
                    siteLogoUrl: brandSetting.siteLogoUrl,
                    siteTitle: brandSetting.siteTitle,
                    faviconUrl: brandSetting.faviconUrl
                } : null,
                configuration: {
                    full_payment_enabled: micrositeConfig ? Boolean(micrositeConfig.full_payment_enabled) : true,
                    partial_payment_enabled: micrositeConfig ? Boolean(micrositeConfig.partial_payment_enabled) : true,
                },
                createdBy: creatorObj ? {
                    ...creatorObj,
                } : null,
            };

            await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
            resultData = result;
        }

        // Validate Expiry in real-time (works for both cache hit and miss)
        if (resultData.shareTokenNeverExpires !== true && resultData.shareTokenExpiresAt) {
            const expiryTime = new Date(resultData.shareTokenExpiresAt);
            if (new Date() > expiryTime) {
                return { error: 'This share link has expired.', status: 410 };
            }
        }

        // Unique Customer + Unique Catalogue Link Tracking
        if (resultData?.brandId) {
            try {
                const clientIp = req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || req?.ip || 'unknown';
                const custId = resultData.customerId || resultData.customer?.id;
                const custIdentifier = custId ? `cust_${custId}` : `ip_${clientIp}`;
                const uniqueKey = `mgr:unique_link_view:${token}:${custIdentifier}`;

                const alreadyCounted = await redisClient.get(uniqueKey);
                if (!alreadyCounted) {
                    // Check DB in case redis was restarted/evicted
                    const hitWhere = {
                        brandId: resultData.brandId,
                        path: `/view?token=${token}`,
                        ...(custId ? { referrer: `customer:${custId}` } : { ip: clientIp })
                    };
                    const existingHit = await MicrositeHit.findOne({ where: hitWhere });

                    if (!existingHit) {
                        await MicrositeHit.create({
                            brandId: resultData.brandId,
                            storeId: resultData.storeId || 0,
                            path: `/view?token=${token}`,
                            ip: clientIp,
                            referrer: custId ? `customer:${custId}` : null,
                            userAgent: req?.headers?.['user-agent'] || null,
                        }).catch((hitErr) => {
                            console.error('[MicrositeHit Log Error]', hitErr.message);
                        });
                    }

                    // Permanently mark this customer + catalogue link as viewed in Redis
                    await redisClient.set(uniqueKey, '1');
                }
            } catch (err) {
                console.error('[Unique View Tracking Error]', err.message);
            }
        }

        // Detailed catalogue-link view log — ONE row per genuine open. Only
        // logged when the link is tied to a real customer, since the
        // dashboard's detailed view groups by customer. Isolated try/catch so
        // a logging failure can never break the actual catalogue view response.
        if (resultData?.brandId && resultData?.id) {
            const custId = resultData.customerId || resultData.customer?.id;
            if (custId) {
                try {
                    // Debounce: a duplicate page-load firing this twice within
                    // the same second (frontend double-effect/double-mount)
                    // must not inflate the count as if the customer opened
                    // the link a second time — only count it once every 3s.
                    const DEBOUNCE_MS = 3000;
                    const recent = await CatalogueLinkView.findOne({
                        where: {
                            brandId: resultData.brandId,
                            catalogueId: resultData.id,
                            customerId: custId,
                            createdAt: { [Op.gte]: new Date(Date.now() - DEBOUNCE_MS) },
                        },
                        order: [['createdAt', 'DESC']],
                    });

                    if (!recent) {
                        await CatalogueLinkView.create({
                            brandId: resultData.brandId,
                            catalogueId: resultData.id,
                            customerId: custId,
                            viewedAt: new Date(),
                        });
                    }
                } catch (viewErr) {
                    console.error('[CatalogueLinkView Log Error]', viewErr.message);
                }
            }
        }

        return { data: resultData };
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET PRODUCT VARIANT BY BARCODE
    // ─────────────────────────────────────────────────────────────────────
    static async getProductByBarcode(req) {
        const { barcode } = req.body || {};
        const { brandId } = req.user;

        if (!barcode || typeof barcode !== 'string' || !barcode.trim()) {
            return { error: 'barcode is required in request body', status: 400 };
        }

        const trimmedBarcode = barcode.trim();

        // Search ProductVariant table using barcode & brandId
        const variant = await ProductVariant.findOne({
            where: {
                barcode: trimmedBarcode,
                brandId
            },
            include: [
                {
                    model: Product,
                    as: 'product',
                    where: { brandId },
                    attributes: ['id', 'product_id', 'title', 'body_html', 'image', 'images', 'status', 'platform', 'brandId'],
                    required: true
                }
            ]
        });

        if (!variant) {
            return { error: 'Product variant not found with this barcode for your brand', status: 404 };
        }

        const variantJson = variant.toJSON();
        const product = variantJson.product;

        const response = {
            ...variantJson,

            // Fallback only for title & description
            title: variantJson.title?.trim() || product.title,
            description: variantJson.description?.trim() || product.body_html,

            //Allow image and images only from variant
            image: variantJson.image,
            images: variantJson.images,

            // Product fields
            status: product.status,
            platform: product.platform,
            brandId: product.brandId,

        };

        delete response.product;
        delete response.inventory_item_id;
        delete response.inventory_policy;

        return {
            data: response
        };
    }
}