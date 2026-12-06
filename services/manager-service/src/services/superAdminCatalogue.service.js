import { v4 as uuidv4 } from 'uuid';
import { Op } from 'sequelize';
import axios from 'axios';
import { sequelize, Customer, Catalogue, CatalogueProduct, Product, ProductVariant, User, Store, CatalogueNote, StoreUser, BrandSetting, CatalogueStore, NoteConfiguration, Campaign, CampaignCatalogue, PlanUsage } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { uploadToCloudinary, deleteFromCloudinary } from '../config/cloudinary.js';

const MASTER_SERVICE_URL =
    process.env.MASTER_SERVICE_URL ||
    (process.env.NODE_ENV === 'production'
        ? 'http://master-service-service'
        : `http://localhost:${process.env.MASTER_SERVICE_PORT || 3005}`);

// ── Plan "Usage Limit" ab CATALOGUE COUNT govern karta hai (microsite hit
// nahi). Same client jo catalogue.service.js me hai — super-admin ke catalogue
// create path ko bhi isi limit ke against check/consume karna hai.
const PlanUsageClient = {
    async canCreateCatalogue(brandId) {
        try {
            const usage = await PlanUsage.findOne({ where: { brandId } });
            if (!usage) return { allowed: true, remaining: null };

            if (usage.status !== 'active') {
                return { allowed: false, error: `Plan is ${usage.status}. Please activate a plan to create catalogues.`, status: 403 };
            }

            if (usage.usageLimit === null || usage.usageLimit === undefined) {
                return { allowed: true, remaining: null };
            }

            const actualCatalogueCount = await Catalogue.count({ where: { brandId } });
            const remaining = usage.usageLimit - actualCatalogueCount;
            if (remaining <= 0) {
                return { allowed: false, remaining: 0, error: 'Usage limit reached for current plan', status: 403 };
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

const CACHE_TTL = 60;

function toISTString(date) {
    if (!date) return null;
    const d = new Date(date);
    const tzOffset = 5.5 * 60 * 60 * 1000;
    const localTime = new Date(d.getTime() + tzOffset);
    return localTime.toISOString().slice(0, -1) + '+05:30';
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
        // if (req?.user?.userType !== 'super_admin' && req?.user?.userType !== 'ens') {
        //     return {
        //         error: "Only Super Admin and ENS users can access this resource.",
        //         status: 403
        //     };
        // }
        return CatalogueService.saveOrShare(body, req);
    }

    // ─────────────────────────────────────────────────────────────────────
    // SAVE OR SHARE (Orchestrator)
    // ─────────────────────────────────────────────────────────────────────
    static async saveOrShare(body, req) {
        // if (req?.user?.userType !== 'super_admin' && req?.user?.userType !== 'ens') {
        //     return {
        //         error: "Only Super Admin and ENS users can access this resource.",
        //         status: 403
        //     };
        // }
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
        // nahi badhne dena (admin panel ka Usage Limit ab catalogue count
        // decide karta hai, microsite hit nahi).
        const catalogueCheck = await PlanUsageClient.canCreateCatalogue(brandId);
        if (!catalogueCheck.allowed) {
            return { error: catalogueCheck.error || 'Usage limit reached for current plan', status: catalogueCheck.status || 403 };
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
        if (!catalogueNote && noteId) {
            const selectedNote = await CatalogueNote.findOne({
                where: { id: noteId, brandId },
            });
            if (!selectedNote) return { error: `Note with id '${noteId}' not found`, status: 404 };
            catalogueNote = selectedNote.content;
        }

        if (!catalogueNote) {
            return {
                error: 'Please provide a note for this catalogue.',
                status: 400
            };
        }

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

            // if (!isBrandCreator) {
            //     const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
            //     if (!assignedStoreIds.includes(numericStoreId)) {
            //         return { error: 'Access denied: You are not assigned to this store', status: 403 };
            //     }
            // }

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
                const vId = item.variantId ?? item.variant_id ?? item.variantIds ?? item.productId ?? item.id;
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
            if (transaction && !transaction.finished) {
                await transaction.rollback().catch(() => { });
            }
            if (error.error && error.status) {
                return error;
            }
            throw error;
        }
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
    // UPDATE
    // ─────────────────────────────────────────────────────────────────────
    static async update(id, body, req) {
        if (req?.user?.userType !== 'super_admin' && req?.user?.userType !== 'ens') {
            return {
                error: "Only Super Admin and ENS users can access this resource.",
                status: 403
            };
        }
        const { userId: staffId, brandId, userType } = req.user;

        const catalogue = await Catalogue.findOne({ where: { id, brandId } });
        if (!catalogue) return { error: 'Catalogue not found or access denied', status: 404 };

        // const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        // if (!isBrandLevel) {
        //     const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
        //     if (catalogue.storeId !== null && !assignedStoreIds.includes(catalogue.storeId)) {
        //         return { error: 'Access denied: Catalogue belongs to another store', status: 403 };
        //     }
        // }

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

            const updatedCatalogue = await Catalogue.findOne({
                where: { id, brandId },
                include: [
                    { model: Customer, as: 'customer', attributes: ['id', 'name', 'phone', 'email'] },
                    { model: Store, as: 'store' },
                    { model: User, as: 'creator', attributes: ['id', 'name', 'email', 'phone', 'userType'] },
                    {
                        model: User,
                        as: 'sharer',
                        attributes: [
                            'id',
                            'name',
                            'email',
                            'phone',
                            'userType'
                        ]
                    },
                    {
                        model: User,
                        as: 'updater',
                        attributes: [
                            'id',
                            'name',
                            'email',
                            'phone',
                            'userType'
                        ]
                    },
                    {
                        model: CatalogueProduct,
                        as: 'products',
                        include: [
                            { model: Product, as: 'product' },
                            { model: ProductVariant, as: 'variant', required: false },
                        ],
                        order: [['sortOrder', 'ASC']],
                    },
                ]
            });
            const updatedJson = updatedCatalogue ? updatedCatalogue.toJSON() : { id, ...updateData };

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
        if (req?.user?.userType !== 'super_admin' && req?.user?.userType !== 'ens') {
            return {
                error: "Only Super Admin and ENS users can access this resource.",
                status: 403
            };
        }
        const { userId: staffId, brandId, userType } = req.user;

        const catalogue = await Catalogue.findOne({ where: { id, brandId } });
        if (!catalogue) return { error: 'Catalogue not found or access denied', status: 404 };

        // Check if catalogue is assigned to any campaign and fetch real campaign names
        const assignedMappings = await CampaignCatalogue.findAll({
            where: { catalogueId: id },
            include: [{ model: Campaign, as: 'campaign', attributes: ['id', 'campaignName'] }]
        });
        const legacyCampaigns = await Campaign.findAll({
            where: { catalogueId: id },
            attributes: ['id', 'campaignName']
        });

        const campaignNames = [
            ...assignedMappings.map(m => m.campaign?.campaignName).filter(Boolean),
            ...legacyCampaigns.map(c => c.campaignName).filter(Boolean)
        ];
        const uniqueCampaignNames = [...new Set(campaignNames)];

        if (uniqueCampaignNames.length > 0) {
            const namesStr = uniqueCampaignNames.map(n => `'${n}'`).join(', ');
            return {
                error: `Catalogue '${catalogue.name || id}' is currently assigned to campaign ${namesStr} and cannot be deleted. Please remove it from the campaign first.`,
                status: 400
            };
        }

        // const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        // if (!isBrandLevel) {
        //     const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
        //     if (catalogue.storeId !== null && !assignedStoreIds.includes(catalogue.storeId)) {
        //         return { error: 'Access denied: Catalogue belongs to another store', status: 403 };
        //     }
        // }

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




    // ─────────────────────────────────────────────────────────────────────
    // SHARE — naya UUID token generate karo, purana replace hoga
    // ─────────────────────────────────────────────────────────────────────
    static async share(catalogueId, req, uploadedFile = null, options = {}) {
        // if (req?.user?.userType !== 'super_admin' && req?.user?.userType !== 'ens') {
        //     return {
        //         error: "Only Super Admin and ENS users can access this resource.",
        //         status: 403
        //     };
        // }
        const { userId: staffId, brandId, userType } = req.user;

        const catalogue = await Catalogue.findOne({
            where: { id: catalogueId, brandId },
        });
        if (!catalogue) return { error: 'Catalogue not found or access denied', status: 404 };

        if (!catalogue.isActive) {
            return { error: 'Inactive catalogue cannot be shared', status: 400 };
        }

        // const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        // if (!isBrandLevel) {
        //     const assignedStoreIds = await getAssignedStoreIds(staffId, req.user.storeId);
        //     if (catalogue.storeId !== null && !assignedStoreIds.includes(catalogue.storeId)) {
        //         return { error: 'Access denied: Catalogue belongs to another store', status: 403 };
        //     }
        // }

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
        }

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
                customerId, // ✅ confirm ke liye return karo
                neverExpires: catalogue.shareTokenNeverExpires,
                expiresAt: toISTString(catalogue.shareTokenExpiresAt),
                ...(pdfDownloadUrl && { pdfDownloadUrl }),
                whatsappUrl: `https://wa.me/${with91}?text=${encodeURIComponent(waText)}`,
            },
        };
    }

    static async assignStores(body, req) {
        if (req?.user?.userType !== 'super_admin' && req?.user?.userType !== 'ens') {
            return {
                error: "Only Super Admin and ENS users can access this resource.",
                status: 403
            };
        }

        const { catalogueId, storeIds } = body || {};
        const brandId = req.user?.brandId;
        const currentUserId = req.user?.userId || req.user?.id || null;

        if (!catalogueId) {
            return { error: 'catalogueId is required', status: 400 };
        }

        if (!Array.isArray(storeIds)) {
            return { error: 'storeIds must be an array', status: 400 };
        }

        // 1. Verify Catalogue Ownership for brandId
        const catalogue = await Catalogue.findOne({
            where: { id: Number(catalogueId), brandId }
        });
        if (!catalogue) {
            return { error: 'Catalogue not found', status: 404 };
        }

        // 2. Deduplicate storeIds and parse numbers
        const uniqueStoreIds = [...new Set(storeIds.map(Number))].filter(id => !isNaN(id) && id > 0);
        if (storeIds.length > 0 && uniqueStoreIds.length === 0) {
            return { error: 'No valid store IDs provided', status: 400 };
        }

        // 3. Verify every store belongs to the same brandId and is active
        if (uniqueStoreIds.length > 0) {
            const validStores = await Store.findAll({
                where: {
                    id: { [Op.in]: uniqueStoreIds },
                    brandId,
                    isActive: true
                }
            });

            if (validStores.length !== uniqueStoreIds.length) {
                return { error: 'One or more store IDs are invalid, inactive, or belong to another brand', status: 404 };
            }
        }

        // 4. Use a database transaction for atomic replacement
        const transaction = await sequelize.transaction();

        try {
            // Delete all existing assignments for this catalogue
            await CatalogueStore.destroy({
                where: { catalogueId: catalogue.id, brandId },
                transaction
            });

            // Prepare records for bulkCreate
            if (uniqueStoreIds.length > 0) {
                const records = uniqueStoreIds.map(storeId => ({
                    catalogueId: catalogue.id,
                    storeId,
                    brandId,
                    createdBy: currentUserId,
                    updatedBy: currentUserId
                }));

                await CatalogueStore.bulkCreate(records, { transaction });
            }

            await transaction.commit();

            await _invalidateListCache(brandId);
            await _invalidateOneCache(catalogue.id);
            if (catalogue.shareToken) {
                const redisClient = await getRedisClient();
                await redisClient.del(`mgr:catalogues:token:${catalogue.shareToken}`);
            }

            return {
                data: {
                    message: 'Catalogue assigned to stores successfully.',
                    catalogueId: catalogue.id,
                    storeIds: uniqueStoreIds
                }
            };
        } catch (error) {
            await transaction.rollback();
            console.error('[Assign Stores Error]', error);
            throw error;
        }
    }

    static async unassignStores(body, req) {
        if (req?.user?.userType !== 'super_admin' && req?.user?.userType !== 'ens') {
            return {
                error: "Only Super Admin and ENS users can access this resource.",
                status: 403
            };
        }

        const { catalogueId, storeIds } = body || {};
        const brandId = req.user?.brandId;

        if (!catalogueId) {
            return { error: 'catalogueId is required', status: 400 };
        }

        // 1. Verify Catalogue Ownership for brandId
        const catalogue = await Catalogue.findOne({
            where: { id: Number(catalogueId), brandId }
        });
        if (!catalogue) {
            return { error: 'Catalogue not found', status: 404 };
        }

        // 2. Build where clause
        const whereClause = { catalogueId: catalogue.id, brandId };
        let targetStoreIds = [];

        if (Array.isArray(storeIds) && storeIds.length > 0) {
            targetStoreIds = [...new Set(storeIds.map(Number))].filter(id => !isNaN(id) && id > 0);
            if (targetStoreIds.length > 0) {
                whereClause.storeId = { [Op.in]: targetStoreIds };
            }
        }

        const transaction = await sequelize.transaction();

        try {
            const deletedCount = await CatalogueStore.destroy({
                where: whereClause,
                transaction
            });

            await transaction.commit();

            await _invalidateListCache(brandId);
            await _invalidateOneCache(catalogue.id);
            if (catalogue.shareToken) {
                const redisClient = await getRedisClient();
                await redisClient.del(`mgr:catalogues:token:${catalogue.shareToken}`);
            }

            return {
                data: {
                    message: 'Catalogue unassigned from stores successfully.',
                    catalogueId: catalogue.id,
                    unassignedStoreIds: targetStoreIds,
                    deletedCount
                }
            };
        } catch (error) {
            if (transaction && !transaction.finished) {
                await transaction.rollback().catch(() => { });
            }
            console.error('[Unassign Stores Error]', error);
            throw error;
        }
    }
}