import { Op } from 'sequelize';
import { Customer, StoreUser, User, Store } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';

const CACHE_TTL = 10;

async function getAssignedStoreIds(userId, defaultStoreId) {
    const assignments = await StoreUser.findAll({ where: { userId } });
    const storeIds = assignments.map(a => a.storeId);
    if (defaultStoreId) storeIds.push(Number(defaultStoreId));
    return [...new Set(storeIds)];
}

// ─────────────────────────────────────────────────────────────────────────────
// CACHE HELPERS — brandId se keyed (adminId/staffId se nahi), taaki ek hi
// brand ke sabhi members (super_admin + sabhi admins) same cache share/
// invalidate karein.
// ─────────────────────────────────────────────────────────────────────────────
async function _invalidateListCache(brandId) {
    const redisClient = await getRedisClient();
    const keysAll = await redisClient.keys(`mgr:customers:all:${brandId}:*`);
    const keysStore = await redisClient.keys(`mgr:customers:store:${brandId}:*`);
    const keys = [...keysAll, ...keysStore];
    if (keys.length) await redisClient.del(keys);
}

async function _invalidateOneCache(id) {
    const redisClient = await getRedisClient();
    const keys = await redisClient.keys(`mgr:customers:${id}:*`);
    if (keys.length) await redisClient.del(keys);
}

export class CustomerService {

    static async create(body, req) {
        const {
            name,
            storeId: bodyStoreId,
            phone,
            email,
            address,
            // Structured Address
            street,
            city,
            state,
            pincode,
            companyName,
            // Primary Contact & Clienteling
            preferredLanguage,
            preferredCatalogChannel,
            vipTier,
            preferredStoreBranch,
            // Catalog Category
            catalogCategory,
            // Jewelry Preferences
            goldPurity,
            gemstonePreference,
            aestheticCollection,
            favoriteColors,
            // Jewelry Size Profile
            ringSize,
            bangleSize,
            necklaceLength,
            earringStyle,
            braceletSize,
            // Apparel Size Profile
            topSize,
            bottomSize,
            fitPreference,
            // Purchase Intelligence
            lastPurchasedItem,
            lastBuyGoldKaratage,
            lastPurchaseDate,
            lastPurchasePrice,
            lifetimeSpendCapacity,
            targetBudgetSegment,
            // Occasion Information
            gender,
            dateOfBirth,
            weddingAnniversary,
            upcomingTargetOccasion,
            // Map Location
            latitude,
            longitude,
            // Stylist Notes
            stylistRemarks,
        } = body;
        const { userId: actorId, brandId } = req.user;
        const isBrandCreator = req.user.userType === 'super_admin' || req.user.userType === 'ens';

        if (!name?.trim()) return { error: 'Name is required', status: 400 };
        if (!phone?.trim()) return { error: 'Phone is required', status: 400 };

        const phoneRegex = /^[+\d\s\-]{7,15}$/;
        if (!phoneRegex.test(phone.trim())) {
            return { error: 'Invalid phone number', status: 400 };
        }

        if (email?.trim()) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email.trim())) {
                return { error: 'Invalid email format', status: 400 };
            }
        }

        if (latitude !== undefined && latitude !== null && latitude !== '') {
            const lat = Number(latitude);
            if (isNaN(lat) || lat < -90 || lat > 90) {
                return { error: 'latitude must be a number between -90 and 90', status: 400 };
            }
        }

        if (longitude !== undefined && longitude !== null && longitude !== '') {
            const lng = Number(longitude);
            if (isNaN(lng) || lng < -180 || lng > 180) {
                return { error: 'longitude must be a number between -180 and 180', status: 400 };
            }
        }

        if (lastPurchasePrice !== undefined && lastPurchasePrice !== null && lastPurchasePrice !== '') {
            const price = Number(lastPurchasePrice);
            if (isNaN(price) || price < 0) {
                return { error: 'lastPurchasePrice must be a non-negative number', status: 400 };
            }
        }

        if (lifetimeSpendCapacity !== undefined && lifetimeSpendCapacity !== null && lifetimeSpendCapacity !== '') {
            const capacity = Number(lifetimeSpendCapacity);
            if (isNaN(capacity) || capacity < 0) {
                return { error: 'lifetimeSpendCapacity must be a non-negative number', status: 400 };
            }
        }

        // StoreId is MANDATORY from request body
        if (bodyStoreId === undefined || bodyStoreId === null || bodyStoreId === '') {
            return {
                error: 'storeId is required. Please specify which store to add this customer to.',
                status: 400
            };
        }

        const numericStoreId = Number(bodyStoreId);
        if (isNaN(numericStoreId)) {
            return { error: 'Invalid storeId. Must be a valid number.', status: 400 };
        }

        const validStore = await Store.findOne({ where: { id: numericStoreId, brandId, isActive: true } });
        if (!validStore) {
            return { error: 'Store not found or access denied for this brand', status: 404 };
        }

        if (!isBrandCreator) {
            const assignedStoreIds = await getAssignedStoreIds(actorId, req.user.storeId);
            if (!assignedStoreIds.includes(numericStoreId)) {
                return { error: 'Access denied: You are not assigned to this store', status: 403 };
            }
        }

        const resolvedStoreId = validStore.id;

        const existingCustomer = await Customer.findOne({
            where: {
                brandId,
                storeId: resolvedStoreId,
                [Op.or]: [
                    { phone: phone.trim() },
                    ...(email?.trim()
                        ? [{ email: email.trim().toLowerCase() }]
                        : [])
                ]
            }
        });

        if (existingCustomer) {
            if (existingCustomer.phone === phone.trim()) {
                return {
                    error: `Customer already exists with phone '${phone.trim()}' in this store`,
                    status: 400
                };
            }

            if (
                email?.trim() &&
                existingCustomer.email === email.trim().toLowerCase()
            ) {
                return {
                    error: `Customer already exists with email '${email.trim().toLowerCase()}' in this store`,
                    status: 400
                };
            }
        }

        let customer;
        try {
            customer = await Customer.create({
                name: name.trim(),
                phone: phone.trim(),
                email: email?.trim().toLowerCase() || null,
                address: address?.trim() || null,
                street: street?.trim() || null,
                city: city?.trim() || null,
                state: state?.trim() || null,
                pincode: pincode?.trim() || null,
                companyName: companyName?.trim() || null,

                preferredLanguage: preferredLanguage?.trim() || null,
                preferredCatalogChannel: preferredCatalogChannel?.trim() || null,
                vipTier: vipTier?.trim() || null,
                preferredStoreBranch: preferredStoreBranch?.trim() || null,

                catalogCategory: catalogCategory?.trim() || null,

                goldPurity: goldPurity?.trim() || null,
                gemstonePreference: gemstonePreference?.trim() || null,
                aestheticCollection: aestheticCollection?.trim() || null,
                favoriteColors: Array.isArray(favoriteColors) ? favoriteColors : (favoriteColors ? [favoriteColors] : []),

                ringSize: ringSize?.trim() || null,
                bangleSize: bangleSize?.trim() || null,
                necklaceLength: necklaceLength?.trim() || null,
                earringStyle: earringStyle?.trim() || null,
                braceletSize: braceletSize?.trim() || null,

                topSize: topSize?.trim() || null,
                bottomSize: bottomSize?.trim() || null,
                fitPreference: fitPreference?.trim() || null,

                lastPurchasedItem: lastPurchasedItem?.trim() || null,
                lastBuyGoldKaratage: lastBuyGoldKaratage?.trim() || null,
                lastPurchaseDate: lastPurchaseDate || null,
                lastPurchasePrice: lastPurchasePrice !== undefined && lastPurchasePrice !== null && lastPurchasePrice !== '' ? Number(lastPurchasePrice) : null,
                lifetimeSpendCapacity: lifetimeSpendCapacity !== undefined && lifetimeSpendCapacity !== null && lifetimeSpendCapacity !== '' ? Number(lifetimeSpendCapacity) : null,
                targetBudgetSegment: targetBudgetSegment?.trim() || null,

                gender: gender?.trim() || null,
                dateOfBirth: dateOfBirth || null,
                weddingAnniversary: weddingAnniversary || null,
                upcomingTargetOccasion: upcomingTargetOccasion?.trim() || null,

                latitude: latitude !== undefined && latitude !== null && latitude !== '' ? Number(latitude) : null,
                longitude: longitude !== undefined && longitude !== null && longitude !== '' ? Number(longitude) : null,

                stylistRemarks: stylistRemarks?.trim() || null,

                staffId: isBrandCreator ? brandId : actorId,   // ✅ staffId null if created by brand owner
                brandId,            // ✅ shared brand (scoping ke liye)
                storeId: resolvedStoreId,            // ✅ auto link store
                createdBy: actorId,
                updatedBy: actorId,
            });
        } catch (err) {
            if (err.name === 'SequelizeUniqueConstraintError') {
                const field = err.errors?.[0]?.path || 'field';
                const value = err.errors?.[0]?.value || '';
                return { error: `Customer already exists with ${field} '${value}' in this store`, status: 400 };
            }
            throw err;
        }

        const reloadedCustomer = await Customer.findOne({
            where: { id: customer.id },
            include: [{ model: User, as: 'creator', attributes: ['id', 'name', 'email', 'phone', 'userType'] }]
        });

        await _invalidateListCache(brandId);
        return { data: reloadedCustomer };
    }

    static async bulkCreate(body, req) {
        const { userId: actorId, brandId } = req.user;
        const customers = Array.isArray(body)
            ? body
            : Array.isArray(body.customers)
                ? body.customers
                : [];

        if (!customers.length) {
            return {
                error: 'Customers array is required',
                status: 400
            };
        }

        const phoneRegex = /^[+\d\s\-]{7,15}$/;
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        const staffAssignment = await StoreUser.findOne({
            where: { userId: actorId }
        });

        // StoreId is MANDATORY from request body
        if (!body?.storeId) {
            return {
                error: 'storeId is required. Please specify which store to add customers to.',
                status: 400
            };
        }

        let storeId = Number(body.storeId);
        if (isNaN(storeId)) {
            return {
                error: 'Invalid storeId. Must be a valid number.',
                status: 400
            };
        }

        const isBrandCreator =
            req.user.userType === 'super_admin' ||
            req.user.userType === 'ens';

        const assignedStoreIds = !isBrandCreator ? await getAssignedStoreIds(actorId, req.user.storeId) : [];

        // Duplicate validation inside payload
        const phoneSet = new Set();
        const emailSet = new Set();

        for (const customer of customers) {

            if (!customer.name?.trim()) {
                return {
                    error: 'Customer name is required',
                    status: 400
                };
            }

            if (!customer.phone?.trim()) {
                return {
                    error: 'Customer phone is required',
                    status: 400
                };
            }

            if (!phoneRegex.test(customer.phone.trim())) {
                return {
                    error: `Invalid phone number: ${customer.phone}`,
                    status: 400
                };
            }

            const phone = customer.phone.trim();

            if (phoneSet.has(phone)) {
                return {
                    error: `Phone number ${phone} is repeated in the uploaded file. Please check and upload again.`,
                    status: 400
                };
            }

            phoneSet.add(phone);

            if (customer.email?.trim()) {

                if (!emailRegex.test(customer.email.trim())) {
                    return {
                        error: `Invalid email: ${customer.email}`,
                        status: 400
                    };
                }

                const email = customer.email.trim().toLowerCase();

                if (emailSet.has(email)) {
                    return {
                        error: `Duplicate email in payload: ${email}`,
                        status: 400
                    };
                }

                emailSet.add(email);
            }

            // Numeric range validations per item
            if (customer.latitude !== undefined && customer.latitude !== null && customer.latitude !== '') {
                const lat = Number(customer.latitude);
                if (isNaN(lat) || lat < -90 || lat > 90) {
                    return { error: `Invalid latitude for customer ${phone}: must be between -90 and 90`, status: 400 };
                }
            }

            if (customer.longitude !== undefined && customer.longitude !== null && customer.longitude !== '') {
                const lng = Number(customer.longitude);
                if (isNaN(lng) || lng < -180 || lng > 180) {
                    return { error: `Invalid longitude for customer ${phone}: must be between -180 and 180`, status: 400 };
                }
            }

            if (customer.lastPurchasePrice !== undefined && customer.lastPurchasePrice !== null && customer.lastPurchasePrice !== '') {
                const price = Number(customer.lastPurchasePrice);
                if (isNaN(price) || price < 0) {
                    return { error: `Invalid lastPurchasePrice for customer ${phone}: must be non-negative`, status: 400 };
                }
            }

            if (customer.lifetimeSpendCapacity !== undefined && customer.lifetimeSpendCapacity !== null && customer.lifetimeSpendCapacity !== '') {
                const capacity = Number(customer.lifetimeSpendCapacity);
                if (isNaN(capacity) || capacity < 0) {
                    return { error: `Invalid lifetimeSpendCapacity for customer ${phone}: must be non-negative`, status: 400 };
                }
            }
        }

        const transaction = await Customer.sequelize.transaction();

        try {

            const createdIds = [];

            for (const customer of customers) {

                // Resolve item-level storeId first (needed for duplicate check)
                let itemStoreId = null;
                const itemRawStoreId = customer.storeId !== undefined ? customer.storeId : (body.storeId !== undefined ? body.storeId : null);
                if (itemRawStoreId !== null && itemRawStoreId !== '' && itemRawStoreId !== undefined) {
                    const numStoreId = Number(itemRawStoreId);
                    if (!isNaN(numStoreId)) {
                        const validStore = await Store.findOne({ where: { id: numStoreId, brandId, isActive: true }, transaction });
                        if (validStore) {
                            if (isBrandCreator || assignedStoreIds.includes(numStoreId)) {
                                itemStoreId = validStore.id;
                            }
                        }
                    }
                }
                if (itemStoreId === null) {
                    itemStoreId = isBrandCreator ? null : storeId;
                }

                // Check for duplicates in this store
                const existingCustomer = await Customer.findOne({
                    where: {
                        brandId,
                        storeId: itemStoreId,
                        [Op.or]: [
                            { phone: customer.phone.trim() },
                            ...(customer.email?.trim()
                                ? [{ email: customer.email.trim().toLowerCase() }]
                                : [])
                        ]
                    },
                    transaction
                });

                if (existingCustomer) {
                    if (existingCustomer.phone === customer.phone.trim()) {
                        return {
                            error: `Customer already exists with phone ${customer.phone} in this store`,
                            status: 400
                        };
                    }
                    if (
                        customer.email?.trim() &&
                        existingCustomer.email === customer.email.trim().toLowerCase()
                    ) {
                        return {
                            error: `Customer already exists with email ${customer.email} in this store`,
                            status: 400
                        };
                    }
                }

                const created = await Customer.create({
                    name: customer.name.trim(),
                    phone: customer.phone.trim(),
                    email: customer.email?.trim().toLowerCase() || null,
                    address: customer.address?.trim() || null,
                    street: customer.street?.trim() || null,
                    city: customer.city?.trim() || null,
                    state: customer.state?.trim() || null,
                    pincode: customer.pincode?.trim() || null,
                    companyName: customer.companyName?.trim() || null,

                    preferredLanguage: customer.preferredLanguage?.trim() || null,
                    preferredCatalogChannel: customer.preferredCatalogChannel?.trim() || null,
                    vipTier: customer.vipTier?.trim() || null,
                    preferredStoreBranch: customer.preferredStoreBranch?.trim() || null,

                    catalogCategory: customer.catalogCategory?.trim() || null,

                    goldPurity: customer.goldPurity?.trim() || null,
                    gemstonePreference: customer.gemstonePreference?.trim() || null,
                    aestheticCollection: customer.aestheticCollection?.trim() || null,
                    favoriteColors: Array.isArray(customer.favoriteColors) ? customer.favoriteColors : (customer.favoriteColors ? [customer.favoriteColors] : []),

                    ringSize: customer.ringSize?.trim() || null,
                    bangleSize: customer.bangleSize?.trim() || null,
                    necklaceLength: customer.necklaceLength?.trim() || null,
                    earringStyle: customer.earringStyle?.trim() || null,
                    braceletSize: customer.braceletSize?.trim() || null,

                    topSize: customer.topSize?.trim() || null,
                    bottomSize: customer.bottomSize?.trim() || null,
                    fitPreference: customer.fitPreference?.trim() || null,

                    lastPurchasedItem: customer.lastPurchasedItem?.trim() || null,
                    lastBuyGoldKaratage: customer.lastBuyGoldKaratage?.trim() || null,
                    lastPurchaseDate: customer.lastPurchaseDate || null,
                    lastPurchasePrice: customer.lastPurchasePrice !== undefined && customer.lastPurchasePrice !== null && customer.lastPurchasePrice !== '' ? Number(customer.lastPurchasePrice) : null,
                    lifetimeSpendCapacity: customer.lifetimeSpendCapacity !== undefined && customer.lifetimeSpendCapacity !== null && customer.lifetimeSpendCapacity !== '' ? Number(customer.lifetimeSpendCapacity) : null,
                    targetBudgetSegment: customer.targetBudgetSegment?.trim() || null,

                    gender: customer.gender?.trim() || null,
                    dateOfBirth: customer.dateOfBirth || null,
                    weddingAnniversary: customer.weddingAnniversary || null,
                    upcomingTargetOccasion: customer.upcomingTargetOccasion?.trim() || null,

                    latitude: customer.latitude !== undefined && customer.latitude !== null && customer.latitude !== '' ? Number(customer.latitude) : null,
                    longitude: customer.longitude !== undefined && customer.longitude !== null && customer.longitude !== '' ? Number(customer.longitude) : null,

                    stylistRemarks: customer.stylistRemarks?.trim() || null,

                    brandId,
                    storeId: itemStoreId,
                    staffId: isBrandCreator ? brandId : actorId,
                    createdBy: actorId,
                    updatedBy: actorId
                }, { transaction });

                createdIds.push(created.id);
            }

            const createdCustomers = await Customer.findAll({
                where: {
                    id: {
                        [Op.in]: createdIds
                    }
                },
                include: [
                    {
                        model: User,
                        as: 'creator',
                        attributes: [
                            'id',
                            'name',
                            'email',
                            'phone',
                            'userType'
                        ]
                    }
                ],
                transaction
            });
            await transaction.commit();
            await _invalidateListCache(brandId);

            return {
                data: {
                    count: createdCustomers.length,
                    customers: createdCustomers
                }
            };

        } catch (error) {
            await transaction.rollback();
            if (error.error && error.status) {
                return error;
            }
            throw error;
        }
    }

    static async getAll(req) {
        let { page = 1, limit = 10, search, isActive } = req.query;
        page = Number(page);
        limit = Number(limit);
        if (search?.trim()) page = 1;
        const offset = (page - 1) * limit;

        const { userId, brandId, userType } = req.user;
        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        const cacheUserScope = isBrandLevel ? 'all' : `user:${userId}`;

        const cacheKey = `mgr:customers:all:${brandId}:${cacheUserScope}:${page}:${limit}:${search?.trim() || ''}:${isActive ?? ''}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const whereClause = { brandId };
        if (!isBrandLevel) {
            whereClause.createdBy = userId;
        }

        if (search?.trim()) {
            const searchPattern = `%${search.trim()}%`;
            whereClause[Op.or] = [
                { name: { [Op.iLike]: searchPattern } },
                { email: { [Op.iLike]: searchPattern } },
                { phone: { [Op.iLike]: searchPattern } },
                { companyName: { [Op.iLike]: searchPattern } },
                { city: { [Op.iLike]: searchPattern } },
                { state: { [Op.iLike]: searchPattern } },
                { vipTier: { [Op.iLike]: searchPattern } },
            ];
        }

        if (isActive !== undefined) whereClause.isActive = isActive === 'true';

        const { count, rows } = await Customer.findAndCountAll({
            where: whereClause,
            include: [
                { model: User, as: 'creator', attributes: ['id', 'name', 'email', 'phone', 'userType'] },
                { model: Store, as: 'store', attributes: ['id', 'storeCode', 'storeDetails'], required: false }
            ],
            order: [['createdAt', 'DESC']],
            limit,
            offset,
            distinct: true,
        });

        const enrichedRows = rows.map(row => {
            const customer = row.toJSON();
            if (customer.store) {
                customer.storeName = customer.store.storeDetails?.name || customer.store.storeDetails?.storeName || customer.store.storeCode;
                customer.storeCode = customer.store.storeCode;
                customer.storeAddress = customer.store.storeDetails?.addressDetails?.address || null;
            }
            return customer;
        });

        const result = {
            totalRecords: count,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            limit,
            data: enrichedRows,
        };

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
        return result;
    }

    static async getByStore(req) {
        let { page = 1, limit = 10, search, isActive, storeId } = req.query;
        page = Number(page);
        limit = Number(limit);
        if (search?.trim()) page = 1;
        const offset = (page - 1) * limit;

        const { userId: actorId, brandId, userType } = req.user;

        // Resolve storeId
        let resolvedStoreId = storeId ? Number(storeId) : null;
        if (!resolvedStoreId) {
            const staffAssignment = await StoreUser.findOne({ where: { userId: actorId } });
            resolvedStoreId = req.user.storeId || staffAssignment?.storeId || null;
        }

        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        const cacheUserScope = isBrandLevel ? 'all' : `user:${actorId}`;

        const cacheKey = `mgr:customers:store:${brandId}:${resolvedStoreId || 'all'}:${cacheUserScope}:${page}:${limit}:${search?.trim() || ''}:${isActive ?? ''}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const whereClause = { brandId };
        if (resolvedStoreId) {
            whereClause.storeId = resolvedStoreId;
        }
        // Store-level customers: all staff in store see all customers
        // No createdBy filter - customers are store-level entities

        if (search?.trim()) {
            const searchPattern = `%${search.trim()}%`;
            whereClause[Op.or] = [
                { name: { [Op.iLike]: searchPattern } },
                { email: { [Op.iLike]: searchPattern } },
                { phone: { [Op.iLike]: searchPattern } },
                { companyName: { [Op.iLike]: searchPattern } },
                { city: { [Op.iLike]: searchPattern } },
                { state: { [Op.iLike]: searchPattern } },
                { vipTier: { [Op.iLike]: searchPattern } },
            ];
        }

        if (isActive !== undefined) whereClause.isActive = isActive === 'true';

        const { count, rows } = await Customer.findAndCountAll({
            where: whereClause,
            include: [
                { model: User, as: 'creator', attributes: ['id', 'name', 'email', 'phone', 'userType'] },
                { model: Store, as: 'store', attributes: ['id', 'storeCode', 'storeDetails'], required: false }
            ],
            order: [['createdAt', 'DESC']],
            limit,
            offset,
            distinct: true,
        });

        const enrichedRows = rows.map(row => {
            const customer = row.toJSON();
            if (customer.store) {
                customer.storeName = customer.store.storeDetails?.name || customer.store.storeDetails?.storeName || customer.store.storeCode;
                customer.storeCode = customer.store.storeCode;
                customer.storeAddress = customer.store.storeDetails?.addressDetails?.address || null;
            }
            return customer;
        });

        const result = {
            totalRecords: count,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            limit,
            data: enrichedRows,
        };

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
        return result;
    }

    // ⚠️ GET BY ID — ye wahi method hai jo pehle staffId se filter karta tha
    static async getById(id, req) {
        const { brandId } = req.user;

        const cacheKey = `mgr:customers:${id}:${brandId}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const customer = await Customer.findOne({
            where: { id, brandId },
            include: [{ model: User, as: 'creator', attributes: ['id', 'name', 'email', 'phone', 'userType'] }]
        });
        if (customer) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(customer));
        return customer;
    }

    // ⚠️ UPDATE — ye method bhi pehle staffId se filter karta tha (isliye
    // sirf khud-banaya customer hi update ho pata tha, doosre admin/super_admin
    // ke banaye customer "not found" dete the)
    static async update(id, body, req) {
        const { userId: actorId, brandId, userType } = req.user;

        const customer = await Customer.findOne({ where: { id, brandId } });
        if (!customer) return { error: 'Customer not found or access denied', status: 404 };

        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        if (!isBrandLevel) {
            const assignedStoreIds = await getAssignedStoreIds(actorId, req.user.storeId);
            if (customer.storeId !== null && !assignedStoreIds.includes(customer.storeId)) {
                return { error: 'Access denied: Customer belongs to another store', status: 403 };
            }
        }

        const {
            name,
            phone,
            email,
            address,
            isActive,
            storeId: bodyStoreId,
            // Structured Address
            street,
            city,
            state,
            pincode,
            companyName,
            // Primary Contact & Clienteling
            preferredLanguage,
            preferredCatalogChannel,
            vipTier,
            preferredStoreBranch,
            // Catalog Category
            catalogCategory,
            // Jewelry Preferences
            goldPurity,
            gemstonePreference,
            aestheticCollection,
            favoriteColors,
            // Jewelry Size Profile
            ringSize,
            bangleSize,
            necklaceLength,
            earringStyle,
            braceletSize,
            // Apparel Size Profile
            topSize,
            bottomSize,
            fitPreference,
            // Purchase Intelligence
            lastPurchasedItem,
            lastBuyGoldKaratage,
            lastPurchaseDate,
            lastPurchasePrice,
            lifetimeSpendCapacity,
            targetBudgetSegment,
            // Occasion Information
            gender,
            dateOfBirth,
            weddingAnniversary,
            upcomingTargetOccasion,
            // Map Location
            latitude,
            longitude,
            // Stylist Notes
            stylistRemarks,
        } = body;

        if (phone) {
            const phoneRegex = /^[+\d\s\-]{7,15}$/;
            if (!phoneRegex.test(phone.trim())) return { error: 'Invalid phone number', status: 400 };

            if (phone.trim() !== customer.phone) {
                const existing = await Customer.findOne({ where: { brandId, storeId: customer.storeId, phone: phone.trim() } });
                if (existing) return { error: `Customer already exists with phone ${phone.trim()} in this store`, status: 400 };
            }
        }
        if (email) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email.trim())) return { error: 'Invalid email format', status: 400 };

            if (email.trim().toLowerCase() !== customer.email) {
                const existing = await Customer.findOne({ where: { brandId, storeId: customer.storeId, email: email.trim().toLowerCase() } });
                if (existing) return { error: `Customer already exists with email ${email.trim()} in this store`, status: 400 };
            }
        }

        const updateData = { updatedBy: actorId };
        if (name !== undefined) updateData.name = name.trim();
        if (phone !== undefined) updateData.phone = phone.trim();
        if (email !== undefined) updateData.email = email.trim().toLowerCase();
        if (address !== undefined) updateData.address = address?.trim() || null;
        if (isActive !== undefined) updateData.isActive = isActive;

        // Structured Address
        if (street !== undefined) updateData.street = street?.trim() || null;
        if (city !== undefined) updateData.city = city?.trim() || null;
        if (state !== undefined) updateData.state = state?.trim() || null;
        if (pincode !== undefined) updateData.pincode = pincode?.trim() || null;
        if (companyName !== undefined) updateData.companyName = companyName?.trim() || null;

        // Primary Contact & Clienteling
        if (preferredLanguage !== undefined) updateData.preferredLanguage = preferredLanguage?.trim() || null;
        if (preferredCatalogChannel !== undefined) updateData.preferredCatalogChannel = preferredCatalogChannel?.trim() || null;
        if (vipTier !== undefined) updateData.vipTier = vipTier?.trim() || null;
        if (preferredStoreBranch !== undefined) updateData.preferredStoreBranch = preferredStoreBranch?.trim() || null;

        // Catalog Category
        if (catalogCategory !== undefined) updateData.catalogCategory = catalogCategory?.trim() || null;

        // Jewelry Preferences
        if (goldPurity !== undefined) updateData.goldPurity = goldPurity?.trim() || null;
        if (gemstonePreference !== undefined) updateData.gemstonePreference = gemstonePreference?.trim() || null;
        if (aestheticCollection !== undefined) updateData.aestheticCollection = aestheticCollection?.trim() || null;
        if (favoriteColors !== undefined) {
            updateData.favoriteColors = Array.isArray(favoriteColors) ? favoriteColors : (favoriteColors ? [favoriteColors] : []);
        }

        // Jewelry Size Profile
        if (ringSize !== undefined) updateData.ringSize = ringSize?.trim() || null;
        if (bangleSize !== undefined) updateData.bangleSize = bangleSize?.trim() || null;
        if (necklaceLength !== undefined) updateData.necklaceLength = necklaceLength?.trim() || null;
        if (earringStyle !== undefined) updateData.earringStyle = earringStyle?.trim() || null;
        if (braceletSize !== undefined) updateData.braceletSize = braceletSize?.trim() || null;

        // Apparel Size Profile
        if (topSize !== undefined) updateData.topSize = topSize?.trim() || null;
        if (bottomSize !== undefined) updateData.bottomSize = bottomSize?.trim() || null;
        if (fitPreference !== undefined) updateData.fitPreference = fitPreference?.trim() || null;

        // Purchase Intelligence
        if (lastPurchasedItem !== undefined) updateData.lastPurchasedItem = lastPurchasedItem?.trim() || null;
        if (lastBuyGoldKaratage !== undefined) updateData.lastBuyGoldKaratage = lastBuyGoldKaratage?.trim() || null;
        if (lastPurchaseDate !== undefined) updateData.lastPurchaseDate = lastPurchaseDate || null;
        if (lastPurchasePrice !== undefined) updateData.lastPurchasePrice = lastPurchasePrice !== null && lastPurchasePrice !== '' ? Number(lastPurchasePrice) : null;
        if (lifetimeSpendCapacity !== undefined) updateData.lifetimeSpendCapacity = lifetimeSpendCapacity !== null && lifetimeSpendCapacity !== '' ? Number(lifetimeSpendCapacity) : null;
        if (targetBudgetSegment !== undefined) updateData.targetBudgetSegment = targetBudgetSegment?.trim() || null;

        // Occasion Information
        if (gender !== undefined) updateData.gender = gender?.trim() || null;
        if (dateOfBirth !== undefined) updateData.dateOfBirth = dateOfBirth || null;
        if (weddingAnniversary !== undefined) updateData.weddingAnniversary = weddingAnniversary || null;
        if (upcomingTargetOccasion !== undefined) updateData.upcomingTargetOccasion = upcomingTargetOccasion?.trim() || null;

        // Map Location
        if (latitude !== undefined) updateData.latitude = latitude !== null && latitude !== '' ? Number(latitude) : null;
        if (longitude !== undefined) updateData.longitude = longitude !== null && longitude !== '' ? Number(longitude) : null;

        // Stylist Notes
        if (stylistRemarks !== undefined) updateData.stylistRemarks = stylistRemarks?.trim() || null;

        try {
            await Customer.update(updateData, { where: { id } });
        } catch (err) {
            if (err.name === 'SequelizeUniqueConstraintError') {
                const field = err.errors?.[0]?.path || 'field';
                const value = err.errors?.[0]?.value || '';
                return { error: `Customer already exists with ${field} '${value}' in this store`, status: 400 };
            }
            throw err;
        }

        await _invalidateOneCache(id);
        await _invalidateListCache(brandId);

        return {
            data: await Customer.findOne({
                where: { id },
                include: [{ model: User, as: 'creator', attributes: ['id', 'name', 'email', 'phone', 'userType'] }]
            })
        };
    }

    // ⚠️ DELETE — same fix
    static async delete(id, req) {
        const { userId: actorId, brandId, userType } = req.user;

        const customer = await Customer.findOne({ where: { id, brandId } });
        if (!customer) return { error: 'Customer not found or access denied', status: 404 };

        const isBrandLevel = userType === 'super_admin' || userType === 'ens';
        if (!isBrandLevel) {
            const assignedStoreIds = await getAssignedStoreIds(actorId, req.user.storeId);
            if (customer.storeId !== null && !assignedStoreIds.includes(customer.storeId)) {
                return { error: 'Access denied: Customer belongs to another store', status: 403 };
            }
        }

        await Customer.destroy({ where: { id } });

        await _invalidateOneCache(id);
        await _invalidateListCache(brandId);
        return { data: null };
    }
}
