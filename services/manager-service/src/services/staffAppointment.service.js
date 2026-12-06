import { Op } from 'sequelize';
import { Appointment, Customer, Catalogue, Product, ProductVariant, StaffAvailability, sequelize, User } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';

// Customer-facing slots are cached under "cs:appointments:slots:store:<storeId>:<date>"
// (see customer-service/appointment.service.js) — this MUST match that key
// pattern, otherwise adding/removing/blocking a slot here never invalidates
// what the customer actually sees, and they keep getting a stale
// "no slots available" (or a stale slot list) for up to CACHE_TTL.
async function _invalidateAvailabilityCache(staffId, storeId) {
    const redisClient = await getRedisClient();
    // Clear STORE-LEVEL cache (not staff-level, not brand-level)
    const keys = await redisClient.keys(`cs:appointments:slots:store:${storeId}:*`);
    if (keys.length) await redisClient.del(keys);
}

function _isValidTime(timeStr) {
    return /^\d{2}:\d{2}(:\d{2})?$/.test(timeStr);
}

function _toMinutes(t) {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
}

// endTime - startTime (dono "HH:MM") ke beech ke minutes nikalta hai
function _minutesBetween(startTime, endTime) {
    return _toMinutes(endTime) - _toMinutes(startTime);
}

// ── Date-slot scheduling rules ─────────────────────────────────────────
// Slots 10:00–17:00 (IST) ke beech, aur kam se kam 10 minute aage ke hi ban
// sakte hai. Weekends (Sat/Sun) allowed hain. Har time range automatically
// 30-minute slots mein split hota hai. Server UTC pe chalta hai, isliye "abhi"
// hamesha IST me nikalte hai.
const BUSINESS_START = '10:00';
const BUSINESS_END = '17:00';
const MIN_LEAD_MINUTES = 10;
const MAX_DATES_PER_REQUEST = 90;
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// { date: 'YYYY-MM-DD', minutes: minutes since IST midnight }
function _nowIST() {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(new Date()).map((p) => [p.type, p.value]),
    );
    return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

// Check if an appointment's scheduled time has passed (expired).
// Uses the appointment's endTime, not startTime: slot remains active while currentTime < endTime.
function _isAppointmentExpired(appointmentDate, appointmentTime, appointmentEndTime) {
    const nowIST = _nowIST();

    // If appointment date is in the past, it's definitely expired
    if (appointmentDate < nowIST.date) return true;

    // If appointment date is in the future, it's not expired
    if (appointmentDate > nowIST.date) return false;

    // Same day: compare against endTime (not startTime)
    const [h, m] = (appointmentEndTime || appointmentTime).slice(0, 5).split(':').map(Number);
    const appointmentEndMinutes = h * 60 + m;

    // Appointment expired if its end time has passed
    return appointmentEndMinutes <= nowIST.minutes;
}

// 'YYYY-MM-DD' → UTC Date (timezone se independent), invalid ho to null
function _parseDate(str) {
    if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str.trim())) return null;
    const [y, m, d] = str.trim().split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt : null;
}

const _formatDate = (dt) => dt.toISOString().slice(0, 10);
const _isWeekend = (dt) => dt.getUTCDay() === 0 || dt.getUTCDay() === 6;

// Generate individual 30-minute slots from startTime to endTime
// ONLY if duration > 60 minutes (1 hour)
// If duration <= 60 minutes, returns single slot (no splitting)
// Example: 10:00 to 11:00 (1 hour) → [{ startTime: '10:00', endTime: '11:00' }] (no split)
// Example: 10:00 to 12:00 (2 hours) → [{ startTime: '10:00', endTime: '10:30' }, { startTime: '10:30', endTime: '11:00' }, ...] (split)
function _generateHalfHourSlots(startTime, endTime) {
    const slots = [];
    let current = _toMinutes(startTime);
    const end = _toMinutes(endTime);
    const durationMinutes = end - current;

    // If 1 hour or less, keep as single slot (no splitting)
    if (durationMinutes <= 60) {
        return [{ startTime, endTime }];
    }

    // If more than 1 hour, split into 30-minute slots
    while (current < end) {
        const slotEnd = Math.min(current + 30, end);
        const slotStart = String(Math.floor(current / 60)).padStart(2, '0') + ':' + String(current % 60).padStart(2, '0');
        const slotEndFormatted = String(Math.floor(slotEnd / 60)).padStart(2, '0') + ':' + String(slotEnd % 60).padStart(2, '0');

        // Only create slot if it's a full 30 minutes (don't create partial slots at the end)
        if (slotEnd - current === 30) {
            slots.push({ startTime: slotStart, endTime: slotEndFormatted });
        }
        current += 30;
    }

    return slots;
}

// Body se dates ki list banata hai:
//   specificDate: "2026-07-13"                     → ek date (purana tarika)
//   specificDates: ["2026-07-13", "2026-07-15"]   → multiple dates
//   startDate + endDate                            → range (saari dates, including weekends)
// Returns { dates } ya { error, status }
function _resolveDates({ specificDate, specificDates, startDate, endDate }) {
    const today = _nowIST().date;
    let dates = [];

    if (startDate !== undefined || endDate !== undefined) {
        const start = _parseDate(startDate);
        const end = _parseDate(endDate);
        if (!start) return { error: 'startDate is required and must be a valid date (YYYY-MM-DD)', status: 400 };
        if (!end) return { error: 'endDate is required and must be a valid date (YYYY-MM-DD)', status: 400 };
        if (end < start) return { error: 'endDate must be on or after startDate', status: 400 };
        const days = Math.round((end - start) / 86400000) + 1;
        if (days > MAX_DATES_PER_REQUEST) {
            return { error: `Date range cannot be more than ${MAX_DATES_PER_REQUEST} days`, status: 400 };
        }
        for (let dt = new Date(start); dt <= end; dt.setUTCDate(dt.getUTCDate() + 1)) {
            dates.push(_formatDate(dt));
        }
        if (!dates.length) return { error: 'The selected date range is invalid', status: 400 };
    } else {
        const list = specificDates !== undefined ? specificDates : (specificDate !== undefined ? [specificDate] : []);
        if (!Array.isArray(list) || !list.length) {
            return { error: 'specificDate, specificDates or startDate/endDate is required (YYYY-MM-DD)', status: 400 };
        }
        if (list.length > MAX_DATES_PER_REQUEST) {
            return { error: `You can select at most ${MAX_DATES_PER_REQUEST} dates at once`, status: 400 };
        }
        for (const raw of list) {
            const dt = _parseDate(raw);
            if (!dt) return { error: `Invalid date '${raw}' (YYYY-MM-DD required)`, status: 400 };
            dates.push(_formatDate(dt));
        }
        dates = [...new Set(dates)].sort();
    }

    const past = dates.find((d) => d < today);
    if (past) return { error: `${past} is in the past. Please select today or a future date`, status: 400 };

    return { dates };
}

export class StaffAppointmentService {

    // ─────────────────────────────────────────────────────────────────────
    // GET ALL APPOINTMENTS — staff ke saare customers ke appointments
    // Query: page, limit, date, status, customerId, dateFilter, search
    // dateFilter: 'today' | 'lastWeek' | 'last30Days' | 'all' (default: all)
    // NOTE: intentionally NO Redis caching — appointment status/data changes
    // live (confirm/complete, or direct DB edits), so this always reads fresh.
    // ─────────────────────────────────────────────────────────────────────
    static async getAllAppointments(req) {
        let { page = 1, limit = 10, date, status, customerId, search, dateFilter = 'all', storeId: queryStoreId } = req.query;
        page = Number(page);
        limit = Number(limit);
        const offset = (page - 1) * limit;
        const { userId: staffId, storeId: jwtStoreId, brandId, userType } = req.user;

        // Use query param storeId if provided, otherwise use JWT storeId
        const storeId = queryStoreId ? Number(queryStoreId) : jwtStoreId;

        // Super admin can work at brand level (no storeId required)
        const isSuperAdmin = userType === 'super_admin' || userType === 'ens';
        if (!isSuperAdmin && !storeId) {
            return { error: 'storeId is required', status: 400 };
        }

        // Get today's date
        const now = new Date();
        const today = now.toISOString().split('T')[0];
        const todayDate = new Date(today);

        // Apply dateFilter if set
        let dateRangeStart, dateRangeEnd, dateFilterLabel;
        if (dateFilter !== 'all') {
            switch (dateFilter) {
                case 'today':
                    dateRangeStart = today;
                    dateRangeEnd = today;
                    dateFilterLabel = 'Today';
                    break;

                case 'lastWeek': {
                    // Previous 7 days from yesterday
                    const sevenDaysAgo = new Date(todayDate);
                    sevenDaysAgo.setUTCDate(todayDate.getUTCDate() - 7);
                    const yesterday = new Date(todayDate);
                    yesterday.setUTCDate(todayDate.getUTCDate() - 1);
                    dateRangeStart = sevenDaysAgo.toISOString().split('T')[0];
                    dateRangeEnd = yesterday.toISOString().split('T')[0];
                    dateFilterLabel = 'Last 7 Days';
                    break;
                }

                case 'last30Days': {
                    // Previous 30 days from yesterday
                    const thirtyDaysAgo = new Date(todayDate);
                    thirtyDaysAgo.setUTCDate(todayDate.getUTCDate() - 30);
                    const yesterday = new Date(todayDate);
                    yesterday.setUTCDate(todayDate.getUTCDate() - 1);
                    dateRangeStart = thirtyDaysAgo.toISOString().split('T')[0];
                    dateRangeEnd = yesterday.toISOString().split('T')[0];
                    dateFilterLabel = 'Last 30 Days';
                    break;
                }

                default:
                    dateFilterLabel = 'All Data';
            }
        } else {
            dateFilterLabel = 'All Data';
        }

        // Role-based appointment access
        const isAdminRole = ['manager'].includes(userType);  // Only manager gets admin-level view

        let whereClause;
        if (isSuperAdmin) {
            // Super admin: brand-level appointments
            whereClause = { brandId };
        } else if (isAdminRole && storeId) {
            // Admin roles: store-level appointments
            whereClause = { storeId };
        } else {
            // Regular staff: appointments from their own catalogues only
            const staffCatalogues = await Catalogue.findAll({
                where: { brandId, staffId },
                attributes: ['id'],
                raw: true,
            });
            const catalogueIds = staffCatalogues.map(c => c.id);
            whereClause = {
                catalogueId: catalogueIds.length ? { [Op.in]: catalogueIds } : -1,
                brandId
            };
        }

        if (storeId && !isAdminRole) {
            whereClause.storeId = storeId;
        }
        if (date) whereClause.date = date;
        if (dateRangeStart && dateRangeEnd && !date) {
            whereClause.date = { [Op.gte]: dateRangeStart, [Op.lte]: dateRangeEnd };
        }
        if (status) whereClause.status = status;
        if (customerId) whereClause.customerId = customerId;
        if (typeof search === 'string' && search.trim().length > 0) {
            const trimmed = search.trim();

            // Split multi-word search into individual words
            const words = trimmed.split(/\s+/).filter(w => w.length > 0);

            // For multi-word search: all words must match (AND condition)
            if (words.length > 1) {
                const andConditions = words.map(word => {
                    const escaped = word.replace(/[%_\\]/g, '\\$&');
                    const pattern = `%${escaped}%`;
                    return {
                        [Op.or]: [
                            { '$customer.name$': { [Op.iLike]: pattern } },
                            { '$customer.email$': { [Op.iLike]: pattern } },
                            { '$customer.phone$': { [Op.iLike]: pattern } },
                            { '$catalogue.name$': { [Op.iLike]: pattern } },
                        ]
                    };
                });
                whereClause[Op.and] = andConditions;
            } else {
                // Single word search: search as before
                const escaped = trimmed.replace(/[%_\\]/g, '\\$&');
                const pattern = `%${escaped}%`;
                whereClause[Op.or] = [
                    { '$customer.name$': { [Op.iLike]: pattern } },
                    { '$customer.email$': { [Op.iLike]: pattern } },
                    { '$customer.phone$': { [Op.iLike]: pattern } },
                    { '$catalogue.name$': { [Op.iLike]: pattern } },
                ];
            }
        }

        const { rows, count } = await Appointment.findAndCountAll({
            where: whereClause,
            include: [
                {
                    model: Customer,
                    as: 'customer',
                    attributes: ['id', 'name', 'email', 'phone'],
                },
                {
                    model: Catalogue,
                    as: 'catalogue',
                    attributes: ['id', 'name', 'note'],
                },
                {
                    model: User,
                    as: 'staff',
                    attributes: ['id', 'name'],
                },
            ],
            subQuery: false,
            limit,
            offset,
            order: [['createdAt', 'DESC']],
        });

        // Auto-close any expired pending/confirmed appointments (uses endTime, not startTime)
        const expiredIds = rows
            .filter(r => ['pending', 'confirmed'].includes(r.status) && _isAppointmentExpired(r.date, r.time, r.endTime))
            .map(r => r.id);

        if (expiredIds.length > 0) {
            await Appointment.update({ status: 'closed' }, { where: { id: { [Op.in]: expiredIds } } });
            // Update rows in-memory with new status
            rows.forEach(r => {
                if (expiredIds.includes(r.id)) r.status = 'closed';
            });
        }

        // Frontend "Service" column ke liye catalogue ka naam flat field ke
        // roop mein bhi bhej do (jo appointment kisi catalogue se linked hai
        // uska naam dikh jaye, warna "—")
        // Staff name ko bhi flat field mein add karo
        let plainRows = rows.map((r) => {
            const json = r.toJSON();
            return { ...json, serviceName: json.catalogue?.name || null, staffName: json.staff?.name || null };
        });

        // Har appointment ke "products" (productId + optional variantId) ko poori detail mein resolve karo
        const allProductIds = [
            ...new Set(
                plainRows.flatMap((r) => (Array.isArray(r.products) ? r.products.map((p) => p.productId).filter(Boolean) : [])),
            ),
        ];
        const allVariantIds = [
            ...new Set(
                plainRows.flatMap((r) => (Array.isArray(r.products) ? r.products.map((p) => p.variantId).filter(Boolean) : [])),
            ),
        ];

        let productById = new Map();
        let variantByKey = new Map(); // key: "${productId}:${variantId}" or just variantId

        if (allProductIds.length > 0) {
            const products = await Product.findAll({
                where: { id: { [Op.in]: allProductIds } },
                attributes: ['id', 'title', 'images'],
            });
            productById = new Map(products.map((p) => {
                const firstImage = Array.isArray(p.images) && p.images.length > 0 ? p.images[0] : null;
                console.log(`[Product ${p.id}] images:`, p.images, '| firstImage:', firstImage);
                return [p.id, { id: p.id, title: p.title, image: firstImage }];
            }));
        }

        if (allVariantIds.length > 0) {
            const variants = await ProductVariant.findAll({
                where: {
                    [Op.or]: [
                        { variant_id: { [Op.in]: allVariantIds } },
                        { id: { [Op.in]: allVariantIds.filter(v => !isNaN(Number(v))).map(Number) } },
                    ],
                },
                attributes: ['id', 'productId', 'variant_id', 'title', 'images'],
            });
            variants.forEach((v) => {
                const variantImage = Array.isArray(v.images) && v.images.length > 0 ? v.images[0] : null;
                // Store by variant_id and also by id for lookup
                variantByKey.set(String(v.variant_id), {
                    id: v.id,
                    variantId: v.variant_id,
                    productId: v.productId,
                    title: v.title,
                    image: variantImage
                });
                variantByKey.set(String(v.id), {
                    id: v.id,
                    variantId: v.variant_id,
                    productId: v.productId,
                    title: v.title,
                    image: variantImage
                });
            });
        }

        plainRows = plainRows.map((r) => {
            const productDetails = Array.isArray(r.products)
                ? r.products.map((p) => {
                    const product = productById.get(p.productId);
                    if (!product) return null;

                    // If variantId provided, get variant details
                    if (p.variantId) {
                        const variant = variantByKey.get(String(p.variantId));
                        if (variant) {
                            return {
                                id: product.id,
                                variantId: variant.variantId,
                                title: product.title,
                                variantTitle: variant.title,
                                image: variant.image || product.image, // Variant image first, fallback to product image
                            };
                        }
                    }

                    // No variant or variant not found, return product only
                    return {
                        id: product.id,
                        title: product.title,
                        image: product.image,
                    };
                }).filter(Boolean)
                : [];

            let serviceName = r.serviceName;
            if (!serviceName && productDetails.length > 0) {
                serviceName = productDetails.length > 1
                    ? `${productDetails[0].variantTitle || productDetails[0].title} +${productDetails.length - 1} more`
                    : (productDetails[0].variantTitle || productDetails[0].title);
            }

            return { ...r, serviceName, productDetails };
        });

        return {
            rows: plainRows,
            count,
            page,
            limit,
            totalPages: Math.ceil(count / limit),
            dateFilter,
            dateFilterLabel,
            dateRange: dateRangeStart && dateRangeEnd ? `${dateRangeStart} to ${dateRangeEnd}` : 'All dates'
        };
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET APPOINTMENT STATS — kitne customers ne book kiya, status wise count
    // NOTE: intentionally NO Redis caching — same reason as above.
    // ─────────────────────────────────────────────────────────────────────
    static async getAppointmentStats(req) {
        const { userId: staffId, storeId: jwtStoreId, brandId, userType } = req.user;
        const { storeId: queryStoreId } = req.query;

        // Use query param storeId if provided, otherwise use JWT storeId
        const storeId = queryStoreId ? Number(queryStoreId) : jwtStoreId;

        // Super admin can work at brand level (no storeId required)
        const isSuperAdmin = userType === 'super_admin' || userType === 'ens';
        const isAdminRole = ['manager'].includes(userType);  // Only manager gets admin-level view

        if (!isSuperAdmin && !isAdminRole && !storeId) {
            return { error: 'storeId is required', status: 400 };
        }

        // Role-based appointment stats
        let whereClause;
        if (isSuperAdmin) {
            // Super admin: brand-level stats
            whereClause = { brandId };
        } else if (isAdminRole && storeId) {
            // Admin roles: store-level stats
            whereClause = { storeId, brandId };
        } else {
            // Regular staff: stats from their own catalogues only
            const staffCatalogues = await Catalogue.findAll({
                where: { brandId, staffId },
                attributes: ['id'],
                raw: true,
            });
            const catalogueIds = staffCatalogues.map(c => c.id);
            whereClause = {
                catalogueId: catalogueIds.length ? { [Op.in]: catalogueIds } : -1,
                brandId
            };
        }

        if (storeId && !isAdminRole) {
            whereClause.storeId = storeId;
        }

        const all = await Appointment.findAll({
            where: whereClause,
            attributes: ['status', 'customerId'],
        });

        const statusCount = { pending: 0, confirmed: 0, cancelled: 0, completed: 0 };
        const uniqueCustomers = new Set();

        for (const appt of all) {
            statusCount[appt.status]++;
            uniqueCustomers.add(appt.customerId);
        }

        return {
            totalAppointments: all.length,
            uniqueCustomers: uniqueCustomers.size,
            byStatus: statusCount,
        };
    }

    // ─────────────────────────────────────────────────────────────────────
    // UPDATE APPOINTMENT STATUS — staff confirm/cancel/complete karega
    // ─────────────────────────────────────────────────────────────────────
    static async updateAppointmentStatus(id, body, req) {
        const { status } = body;
        const { userId: staffId, storeId: jwtStoreId, brandId, userType } = req.user;
        const { storeId: queryStoreId } = req.query;
        const { storeId: bodyStoreId } = body;

        // Accept storeId from body, then query, then JWT
        const storeId = bodyStoreId ? Number(bodyStoreId) : (queryStoreId ? Number(queryStoreId) : jwtStoreId);

        // Super admin can work at brand level (no storeId required)
        const isSuperAdmin = userType === 'super_admin' || userType === 'ens';
        const isAdminRole = ['manager'].includes(userType);  // Only manager gets admin-level view

        if (!isSuperAdmin && !isAdminRole && !storeId) {
            return { error: 'storeId is required', status: 400 };
        }

        // Staff sirf confirm ya complete kar sakta hai.
        // Reject / cancel ka access staff ke paas nahi hai.
        const validStatuses = ['confirmed', 'completed'];
        if (!status) return { error: 'Status is required', status: 400 };
        if (status === 'cancelled' || status === 'rejected') {
            return { error: 'You cannot reject or cancel this appointment', status: 403 };
        }
        if (!validStatuses.includes(status)) {
            return { error: `Status can only be: ${validStatuses.join(', ')}`, status: 400 };
        }

        // Role-based appointment update access
        let appointmentWhere;
        if (isSuperAdmin) {
            // Super admin: can update any appointment
            appointmentWhere = { id, brandId };
        } else if (isAdminRole && storeId) {
            // Admin roles: can update appointments in their store
            appointmentWhere = { id, storeId, brandId };
        } else {
            // Regular staff: can only update appointments from their catalogues
            const staffCatalogues = await Catalogue.findAll({
                where: { brandId, staffId },
                attributes: ['id'],
                raw: true,
            });
            const catalogueIds = staffCatalogues.map(c => c.id);
            appointmentWhere = {
                id,
                catalogueId: catalogueIds.length ? { [Op.in]: catalogueIds } : -1,
                brandId
            };
        }

        if (storeId && !isAdminRole) {
            appointmentWhere.storeId = storeId;
        }
        const appointment = await Appointment.findOne({
            where: appointmentWhere,
            include: [
                { model: Customer, as: 'customer', attributes: ['id', 'name', 'email', 'phone'] },
            ],
        });
        if (!appointment) return { error: 'Appointment not found', status: 404 };

        // Allowed transitions: pending → confirmed, confirmed → completed
        const allowedFrom = {
            confirmed: ['pending'],
            completed: ['confirmed'],
        };
        if (!allowedFrom[status].includes(appointment.status)) {
            return { error: `Cannot change status from ${appointment.status} to ${status}`, status: 409 };
        }

        const previousStatus = appointment.status;
        await appointment.update({ status, updatedBy: staffId });

        // Send notification to customer when status changes
        if (previousStatus !== status && appointment.customer?.email) {
            const statusMessages = {
                confirmed: `Your appointment has been confirmed for ${appointment.date} at ${appointment.time}`,
                completed: `Your appointment has been completed. Thank you for visiting us!`,
            };
            try {
                // Notification would be sent here (email/SMS)
                // For now, log the notification intent
                console.log(`[NOTIFICATION] Appointment #${id} status changed to ${status} for customer ${appointment.customer.email}`);
            } catch (e) {
                console.error(`Failed to send notification for appointment #${id}:`, e.message);
            }
        }

        // cache clear
        const redisClient = await getRedisClient();
        const listKeys = await redisClient.keys(`mgr:staff-appts:${staffId}:*`);
        if (listKeys.length) await redisClient.del(listKeys);
        const statsKey = await redisClient.keys(`mgr:staff-appts-stats:${staffId}`);
        if (statsKey.length) await redisClient.del(statsKey);
        // Customer ki list + single appointment cache bhi clear karo, taaki customer ko status turant dikhe
        const customerListKeys = await redisClient.keys(`cs:appointments:all:${appointment.customerId}:*`);
        if (customerListKeys.length) await redisClient.del(customerListKeys);
        const customerOneKeys = await redisClient.keys(`cs:appointments:${id}:*`);
        if (customerOneKeys.length) await redisClient.del(customerOneKeys);
        // customer-facing available-slots cache bhi clear karo (isi Redis instance pe
        // customer-service ne likha hota hai) taaki status change turant reflect ho
        // Use storeId if provided, otherwise use brandId
        const cacheStoreId = storeId || brandId;
        await redisClient.del(`cs:appointments:slots:${cacheStoreId}:${appointment.date}`);

        return { data: appointment };
    }

    // ═════════════════════════════════════════════════════════════════════
    // AVAILABILITY — DATE-WISE SLOTS
    // Ek particular calendar date (jaise 13 July 2026) ke liye actual
    // bookable appointment slots — sirf usi date pe lagu hote hain, kisi
    // aur date pe repeat NAHI hote. Duration khud endTime-startTime se
    // calculate hoti hai. Kisi bhi date ko permanent block bhi kiya ja
    // sakta hai (jab tak khud wapas na kholo).
    // ═════════════════════════════════════════════════════════════════════

    // ADD / REMOVE A SLOT FOR ONE OR MORE CALENDAR DATES (non-recurring)
    // Dates: specificDate (ek) | specificDates [..] | startDate + endDate (range, Sat/Sun skip)
    // Body: { <dates>, startTime, endTime }  →  har date ke liye ek naya bookable slot add karo
    // Body: { <dates>, isAvailable: false }  →  sirf un dates ko band karo (baaki normal)
    // Rules: Mon–Fri only, 10:00–17:00, aaj ke liye start kam se kam 10 minute aage (IST).
    // Sab dates ek saath valid honi chahiye — kisi ek pe bhi clash ho to koi slot nahi banta.
    // Response: ek date → slot object (purana shape), multiple → slots ka array.
    static async setDateSlot(body, req) {
        const { startTime, endTime } = body;
        const isAvailable = !(body.isAvailable === false || body.isAvailable === 'false');
        const { userId: authenticatedUserId, storeId: jwtStoreId, brandId, userType } = req.user;
        const { storeId: queryStoreId } = req.query;
        const { storeId: bodyStoreId } = body;

        // Accept storeId from body (priority), then query params, then JWT
        const storeId = bodyStoreId ? Number(bodyStoreId) : (queryStoreId ? Number(queryStoreId) : jwtStoreId);

        // Super admin can work at brand level (no storeId required)
        const isSuperAdmin = userType === 'super_admin' || userType === 'ens';
        if (!isSuperAdmin && !storeId) {
            return { error: 'storeId is required', status: 400 };
        }

        // OPTION B: Accept optional staffId (for super admin override of other staff)
        let staffId = body.staffId ? Number(body.staffId) : authenticatedUserId;

        // Validate: Only super_admin can override other staff's availability
        if (staffId !== authenticatedUserId && userType !== 'super_admin') {
            return {
                error: 'Only super admin can override other staff members\' availability',
                status: 403
            };
        }

        const resolved = _resolveDates(body);
        if (resolved.error) return resolved;
        const { dates } = resolved;
        const singleDate = body.specificDate !== undefined && body.specificDates === undefined && body.startDate === undefined;
        const respond = (rows) => (singleDate ? rows[0] : rows);

        if (!isAvailable) {
            const blocks = await sequelize.transaction(async (transaction) => {
                const rows = [];
                for (const date of dates) {
                    // Is date ke saare existing rows (working slots ya purane block markers) hata do
                    // taaki kabhi duplicate block records na banein (APP-N-035 fix)
                    let destroyWhere = { staffId, specificDate: date };
                    if (storeId) destroyWhere.storeId = storeId;  // Only add storeId if provided
                    await StaffAvailability.destroy({
                        where: destroyWhere, transaction,
                    });

                    const createPayload = {
                        staffId, brandId,
                        specificDate: date,
                        dayOfWeek: null,
                        startTime: '00:00',
                        endTime: '00:00',
                        isAvailable: false,
                        slotDuration: null,
                        updatedBy: authenticatedUserId,
                        createdBy: authenticatedUserId,
                    };
                    if (storeId) createPayload.storeId = storeId;  // Only add storeId if provided
                    const slot = await StaffAvailability.create(createPayload, { transaction });
                    rows.push(slot);
                }
                return rows;
            });

            await _invalidateAvailabilityCache(staffId, storeId || brandId);
            return { data: respond(blocks) };
        }

        // Switch blocked date back to Working / Unblock (APP-P-051 fix):
        // Agar isAvailable: true bheja hai aur startTime / endTime nahi diya,
        // iska matlab date ko unblock karna hai aur working schedule mein laana hai.
        if (isAvailable && (!startTime?.trim() || !endTime?.trim())) {
            let unblockWhere = { staffId, specificDate: { [Op.in]: dates }, isAvailable: false };
            if (storeId) unblockWhere.storeId = storeId;  // Only add storeId if provided
            await StaffAvailability.destroy({
                where: unblockWhere,
            });
            await _invalidateAvailabilityCache(staffId, storeId || brandId);
            return { data: { dates, isAvailable: true, message: 'Date switched to working successfully' } };
        }

        if (!startTime?.trim()) return { error: 'startTime is required', status: 400 };
        if (!endTime?.trim()) return { error: 'endTime is required', status: 400 };
        if (!_isValidTime(startTime.trim())) return { error: 'Invalid startTime (HH:MM required)', status: 400 };
        if (!_isValidTime(endTime.trim())) return { error: 'Invalid endTime (HH:MM required)', status: 400 };
        const start = startTime.trim().slice(0, 5);
        const end = endTime.trim().slice(0, 5);
        if (start >= end) return { error: 'startTime must be earlier than endTime', status: 400 };
        if (start < BUSINESS_START || end > BUSINESS_END) {
            return { error: `Slots can only be scheduled between ${BUSINESS_START} and ${BUSINESS_END}`, status: 400 };
        }

        const now = _nowIST();
        if (dates.includes(now.date) && _toMinutes(start) < now.minutes + MIN_LEAD_MINUTES) {
            return { error: `Slots for today must start at least ${MIN_LEAD_MINUTES} minutes from now (after ${String(Math.floor((now.minutes + MIN_LEAD_MINUTES) / 60)).padStart(2, '0')}:${String((now.minutes + MIN_LEAD_MINUTES) % 60).padStart(2, '0')} IST)`, status: 400 };
        }

        // Generate 30-minute slots from startTime to endTime
        const halfHourSlots = _generateHalfHourSlots(start, end);
        if (!halfHourSlots.length) {
            return { error: `Cannot create slots. Time range must accommodate at least one 30-minute slot between ${BUSINESS_START} and ${BUSINESS_END}`, status: 400 };
        }

        // Overlap check — saari dates pehle, taaki half-created na rahe
        const override = body.override === true || body.override === 'true';
        let existingWhere = { staffId, specificDate: dates, isAvailable: true };
        if (storeId) existingWhere.storeId = storeId;  // Only add storeId if provided
        const existing = await StaffAvailability.findAll({
            where: existingWhere,
        });
        const clashDates = [...new Set(existing
            .filter((s) => start < s.endTime.slice(0, 5) && s.startTime.slice(0, 5) < end)
            .map((s) => s.specificDate))].sort();

        if (clashDates.length && !override) {
            return { error: `This time clashes with an existing slot on: ${clashDates.join(', ')}. Use override: true to replace`, status: 409 };
        }

        // If override, check that no appointments exist in the overlapping time
        let overriddenAppointments = [];
        if (clashDates.length && override) {
            let appointmentWhere = {
                staffId,
                date: { [Op.in]: clashDates },
                status: { [Op.in]: ['pending', 'confirmed'] },
                time: { [Op.in]: halfHourSlots.map(s => s.startTime) },
            };
            if (storeId) appointmentWhere.storeId = storeId;  // Only add storeId if provided
            const appointments = await Appointment.findAll({
                where: appointmentWhere,
            });
            if (appointments.length) {
                overriddenAppointments = appointments;
                // Only super_admin can override when appointments exist
                if (userType !== 'super_admin') {
                    return { error: `Cannot override: ${appointments.length} appointment(s) already booked in this time. Cannot delete booked appointments. Contact your administrator or super admin to force override.`, status: 409 };
                }
            }
        }

        const slots = await sequelize.transaction(async (transaction) => {
            // If overriding, delete ONLY overlapping availability slots (Partial Override)
            // This preserves non-overlapping slots on the same date
            if (override && existing.length) {
                // Find slots that actually overlap with new time range
                const overlappingSlots = existing.filter(
                    (s) => start < s.endTime.slice(0, 5) && s.startTime.slice(0, 5) < end
                );

                // Delete only overlapping slots by their IDs
                if (overlappingSlots.length > 0) {
                    await StaffAvailability.destroy({
                        where: {
                            id: { [Op.in]: overlappingSlots.map(s => s.id) }
                        },
                        transaction,
                    });
                }
            }

            // Remove "band" markers for these dates
            let bandWhere = { staffId, specificDate: dates, isAvailable: false };
            if (storeId) bandWhere.storeId = storeId;  // Only add storeId if provided
            await StaffAvailability.destroy({
                where: bandWhere, transaction,
            });

            // Create individual 30-minute slots for each date
            const slotsToCreate = [];
            for (const date of dates) {
                for (const slot of halfHourSlots) {
                    const slotPayload = {
                        staffId, brandId,
                        specificDate: date,
                        dayOfWeek: null,
                        startTime: slot.startTime,
                        endTime: slot.endTime,
                        isAvailable: true,
                        slotDuration: 30,
                        createdBy: authenticatedUserId,
                        updatedBy: authenticatedUserId,
                    };
                    if (storeId) slotPayload.storeId = storeId;  // Only add storeId if provided
                    slotsToCreate.push(slotPayload);
                }
            }

            return StaffAvailability.bulkCreate(slotsToCreate, { transaction, returning: true, validate: true });
        });

        await _invalidateAvailabilityCache(staffId, storeId || brandId);

        const response = { data: respond(slots), created: true };

        // If super_admin overrode appointments, include warning in response
        if (overriddenAppointments.length > 0) {
            response.warning = `Super admin override: ${overriddenAppointments.length} appointment(s) were in the affected time range. Staff availability has been updated but appointments remain unchanged. Please handle appointment rescheduling separately.`;
        }

        return response;
    }

    // SET A PERMANENT WEEKLY OFF DAY — this is a recurring BLOCK toggle only,
    // it never defines bookable time slots (those are always per-date, via
    // setDateSlot above).
    // Body: { dayOfWeek, isAvailable? }
    //   isAvailable: false (default) → permanently block this weekday every week
    //   isAvailable: true            → un-block it (removes the block row)
    static async setWeeklySlot(body, req) {
        const { dayOfWeek, isAvailable = false } = body;
        const { userId: staffId, storeId: jwtStoreId, brandId, userType } = req.user;
        const { storeId: queryStoreId } = req.query;

        // Use query param storeId if provided, otherwise use JWT storeId
        const storeId = queryStoreId ? Number(queryStoreId) : jwtStoreId;

        // Super admin can work at brand level (no storeId required)
        const isSuperAdmin = userType === 'super_admin' || userType === 'ens';
        if (!isSuperAdmin && !storeId) {
            return { error: 'storeId is required', status: 400 };
        }

        if (dayOfWeek === undefined || dayOfWeek === null || dayOfWeek === '') {
            return { error: 'dayOfWeek is required (0=Sunday ... 6=Saturday)', status: 400 };
        }
        const day = Number(dayOfWeek);
        if (!Number.isInteger(day) || day < 0 || day > 6) {
            return { error: 'dayOfWeek must be between 0 and 6', status: 400 };
        }

        if (isAvailable === true || isAvailable === 'true') {
            let whereClause = { staffId, dayOfWeek: day };
            if (storeId) whereClause.storeId = storeId;  // Only add storeId if provided
            await StaffAvailability.destroy({ where: whereClause });
            await _invalidateAvailabilityCache(staffId, storeId || brandId);
            return { data: { dayOfWeek: day, isAvailable: true } };
        }

        let findWhere = { staffId, dayOfWeek: day };
        if (storeId) findWhere.storeId = storeId;  // Only add storeId if provided
        const existing = await StaffAvailability.findOne({ where: findWhere });

        const upsertPayload = {
            ...(existing && { id: existing.id }),
            staffId, brandId,
            dayOfWeek: day,
            specificDate: null,
            startTime: '00:00',
            endTime: '00:00',
            isAvailable: false,
            slotDuration: null,
            updatedBy: staffId,
            createdBy: existing ? existing.createdBy : staffId,
        };
        if (storeId) upsertPayload.storeId = storeId;  // Only add storeId if provided

        const [slot] = await StaffAvailability.upsert(upsertPayload, { returning: true });

        await _invalidateAvailabilityCache(staffId, storeId || brandId);
        return { data: slot };
    }

    // REMOVE A PERMANENT WEEKLY OFF DAY — un-blocks the weekday
    // Body: { dayOfWeek }
    static async deleteWeeklySlot(body, req) {
        const { dayOfWeek } = body;
        const { userId: staffId, storeId: jwtStoreId, brandId, userType } = req.user;
        const { storeId: queryStoreId } = req.query;

        // Use query param storeId if provided, otherwise use JWT storeId
        const storeId = queryStoreId ? Number(queryStoreId) : jwtStoreId;

        // Super admin can work at brand level (no storeId required)
        const isSuperAdmin = userType === 'super_admin' || userType === 'ens';
        if (!isSuperAdmin && !storeId) {
            return { error: 'storeId is required', status: 400 };
        }

        if (dayOfWeek === undefined || dayOfWeek === null || dayOfWeek === '') {
            return { error: 'dayOfWeek is required (0=Sunday ... 6=Saturday)', status: 400 };
        }
        const day = Number(dayOfWeek);
        if (!Number.isInteger(day) || day < 0 || day > 6) {
            return { error: 'dayOfWeek must be between 0 and 6', status: 400 };
        }

        let whereClause = { staffId, dayOfWeek: day };
        if (storeId) whereClause.storeId = storeId;  // Only add storeId if provided
        const deleted = await StaffAvailability.destroy({ where: whereClause });
        if (!deleted) return { error: 'No weekly-off block found for this weekday', status: 404 };

        await _invalidateAvailabilityCache(staffId, storeId || brandId);
        return { data: null };
    }

    // GET MY FULL SCHEDULE — date-wise slots with optional date range filter
    // Query params: filter = 'today' | 'thisWeek' | 'lastWeek' | 'next7Days' | 'next30Days' | 'all' (default: all)
    // NOTE: intentionally NO Redis caching — this screen is edited live and must always reflect latest DB state
    static async getMySchedule(req) {
        const { userId: staffId, storeId: jwtStoreId, userType } = req.user;
        const { filter = 'all', storeId: queryStoreId } = req.query;

        // Use query param storeId if provided, otherwise use JWT storeId
        const storeId = queryStoreId ? Number(queryStoreId) : jwtStoreId;

        // Super admin can work at brand level (no storeId required)
        const isSuperAdmin = userType === 'super_admin' || userType === 'ens';
        if (!isSuperAdmin && !storeId) {
            return { error: 'storeId is required', status: 400 };
        }

        // Get today's date (IST)
        const now = new Date();
        const today = now.toISOString().split('T')[0];
        const todayDate = new Date(today);

        // Calculate date ranges for each filter
        let startDate, endDate, filterLabel;

        switch (filter) {
            case 'today':
                startDate = today;
                endDate = today;
                filterLabel = 'Today';
                break;

            case 'thisWeek': {
                // Sunday to Saturday (IST)
                const dayOfWeek = todayDate.getUTCDay();
                const startOfWeek = new Date(todayDate);
                startOfWeek.setUTCDate(todayDate.getUTCDate() - dayOfWeek);
                const endOfWeek = new Date(startOfWeek);
                endOfWeek.setUTCDate(startOfWeek.getUTCDate() + 6);
                startDate = startOfWeek.toISOString().split('T')[0];
                endDate = endOfWeek.toISOString().split('T')[0];
                filterLabel = 'This Week';
                break;
            }

            case 'lastWeek': {
                // Previous 7 days from yesterday
                const sevenDaysAgo = new Date(todayDate);
                sevenDaysAgo.setUTCDate(todayDate.getUTCDate() - 7);
                const yesterday = new Date(todayDate);
                yesterday.setUTCDate(todayDate.getUTCDate() - 1);
                startDate = sevenDaysAgo.toISOString().split('T')[0];
                endDate = yesterday.toISOString().split('T')[0];
                filterLabel = 'Last 7 Days';
                break;
            }

            case 'next7Days': {
                // Next 7 days (including today)
                const nextWeek = new Date(todayDate);
                nextWeek.setUTCDate(todayDate.getUTCDate() + 7);
                startDate = today;
                endDate = nextWeek.toISOString().split('T')[0];
                filterLabel = 'Next 7 Days';
                break;
            }

            case 'next30Days': {
                // Next 30 days (including today)
                const nextMonth = new Date(todayDate);
                nextMonth.setUTCDate(todayDate.getUTCDate() + 30);
                startDate = today;
                endDate = nextMonth.toISOString().split('T')[0];
                filterLabel = 'Next 30 Days';
                break;
            }

            case 'all':
            default:
                filterLabel = 'All Data';
                break;
        }

        // Build where clause with storeId filter
        let whereClause = { staffId, dayOfWeek: null };
        if (storeId) whereClause.storeId = storeId;  // Only add storeId if provided (super_admin can work without it)
        if (startDate && endDate) {
            whereClause.specificDate = { [Op.gte]: startDate, [Op.lte]: endDate };
        }

        const slots = await StaffAvailability.findAll({
            where: whereClause,
            order: [['specificDate', 'ASC']],
        });

        return {
            slots,
            filter,
            filterLabel,
            dateRange: startDate && endDate ? `${startDate} to ${endDate}` : 'All dates',
            count: slots.length,
        };
    }

    // DELETE A SPECIFIC DATE'S SLOT OR BLOCK (by id OR specificDate)
    // Query: id or specificDate or date
    static async deleteDateSlot(queryOrId, req) {
        const { userId: staffId, storeId: jwtStoreId, brandId, userType } = req.user;
        const { storeId: queryStoreId } = req.query;
        const bodyObj = typeof queryOrId === 'object' ? queryOrId : {};
        const { storeId: bodyStoreId } = bodyObj;

        // Accept storeId from body, then query, then JWT
        const storeId = bodyStoreId ? Number(bodyStoreId) : (queryStoreId ? Number(queryStoreId) : jwtStoreId);

        // Super admin can work at brand level (no storeId required)
        const isSuperAdmin = userType === 'super_admin' || userType === 'ens';
        if (!isSuperAdmin && !storeId) {
            return { error: 'storeId is required', status: 400 };
        }

        const id = typeof queryOrId === 'object' ? queryOrId?.id : queryOrId;
        let specificDate = typeof queryOrId === 'object' ? (queryOrId?.specificDate || queryOrId?.date) : null;

        if (!id && !specificDate) return { error: 'id or specificDate is required', status: 400 };

        // If deleting by id, first get the specificDate to ensure we remove ALL block markers for that date
        if (id) {
            let findWhere = { id, staffId };
            if (storeId) findWhere.storeId = storeId;  // Only add storeId if provided
            const slot = await StaffAvailability.findOne({
                where: findWhere,
            });
            if (!slot || slot.specificDate === null) return { error: 'Slot not found', status: 404 };
            specificDate = slot.specificDate;  // ← Get the date from this record
        }

        // Delete ALL records for this specificDate (handles multiple block entries)
        let destroyWhere = { staffId, specificDate };
        if (storeId) destroyWhere.storeId = storeId;  // Only add storeId if provided
        const deleted = await StaffAvailability.destroy({
            where: destroyWhere,
        });

        if (!deleted) return { error: 'No slot or block found for this date', status: 404 };

        await _invalidateAvailabilityCache(staffId, storeId || brandId);
        return { success: true };
    }
}