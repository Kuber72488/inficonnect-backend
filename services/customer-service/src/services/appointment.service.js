import { Op } from 'sequelize';
import { Appointment, Customer, Product, ProductVariant, Catalogue, StaffAvailability, User } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';

const CACHE_TTL = 30;  // Cache expires every 30 seconds

// Reject hone ke baad customer ek appointment ko sirf is limit tak reschedule kar sakta hai
const MAX_RESCHEDULES = 1;

async function _invalidateListCache(customerId) {
    const redisClient = await getRedisClient();
    const keys = await redisClient.keys(`cs:appointments:all:${customerId}:*`);
    if (keys.length) await redisClient.del(keys);
}

async function _invalidateOneCache(id) {
    const redisClient = await getRedisClient();
    const keys = await redisClient.keys(`cs:appointments:${id}:*`);
    if (keys.length) await redisClient.del(keys);
}

async function _invalidateSlotsCache(staffId, date) {
    const redisClient = await getRedisClient();
    const key = `cs:appointments:slots:${staffId}:${date}`;
    await redisClient.del(key);
}

function _isValidDate(dateStr) {
    return !isNaN(new Date(dateStr).getTime());
}

// 0=Sunday ... 6=Saturday — computed from the local Y/M/D parts (not via
// `new Date(dateStr)`, which parses 'YYYY-MM-DD' as UTC midnight and can
// shift a day backward/forward depending on server timezone).
function _dayOfWeek(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).getDay();
}

function _isValidTime(timeStr) {
    return /^\d{2}:\d{2}(:\d{2})?$/.test(timeStr);
}

// ── Date range helpers ─────────────────────────────────────────────────────

// Generate all YYYY-MM-DD strings between startDate and endDate (inclusive).
function _dateRange(startDate, endDate) {
    const dates = [];
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const [ey, em, ed] = endDate.split('-').map(Number);
    const cur = new Date(sy, sm - 1, sd);
    const end = new Date(ey, em - 1, ed);
    while (cur <= end) {
        const y = cur.getFullYear();
        const m = String(cur.getMonth() + 1).padStart(2, '0');
        const d = String(cur.getDate()).padStart(2, '0');
        dates.push(`${y}-${m}-${d}`);
        cur.setDate(cur.getDate() + 1);
    }
    return dates;
}

// IST = UTC + 5h 30min = 330 minutes offset.
// We always use IST explicitly so the logic is correct even when the
// backend server runs on UTC or any other timezone.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // 330 min in ms

function _nowIST() {
    return new Date(Date.now() + IST_OFFSET_MS);
}

// Today's date as YYYY-MM-DD in IST.
function _todayStr() {
    const now = _nowIST();
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

// Business-hours filter: slot must start >= 10:00 and end <= 17:00.
const BIZ_START = '10:00';
const BIZ_END   = '17:00';
// Free-time booking ki duration (minutes). Staff ki availability window isse bada honi chahiye.
const SLOT_MINUTES = 30;

function _toMin(hhmm) {
    const [h, m] = hhmm.slice(0, 5).split(':').map(Number);
    return h * 60 + m;
}

function _toHHMM(min) {
    return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

function _withinBusinessHours(startTime, endTime) {
    return startTime >= BIZ_START && endTime <= BIZ_END;
}

// For today: slot start must be > now (IST) + 10 minutes.
function _isSlotFutureEnough(dateStr, startTime) {
    const today = _todayStr();
    if (dateStr > today) return true; // future date — always ok
    if (dateStr < today) return false; // past date — skip entirely

    // Same day in IST: compare wall-clock using explicit IST time
    const nowIST = _nowIST();
    const [sh, sm] = startTime.split(':').map(Number);
    const slotMinutes = sh * 60 + sm;
    const nowMinutes  = nowIST.getUTCHours() * 60 + nowIST.getUTCMinutes();
    return slotMinutes > nowMinutes + 10;
}

// Check if an appointment's scheduled time has passed (expired).
// Uses the appointment's endTime, not startTime: slot remains active while currentTime < endTime.
function _isAppointmentExpired(appointmentDate, appointmentTime, appointmentEndTime) {
    const today = _todayStr();
    const nowIST = _nowIST();

    // If appointment date is in the past, it's definitely expired
    if (appointmentDate < today) return true;

    // If appointment date is in the future, it's not expired
    if (appointmentDate > today) return false;

    // Same day: compare against endTime (not startTime)
    const [h, m] = (appointmentEndTime || appointmentTime).slice(0, 5).split(':').map(Number);
    const appointmentEndMinutes = h * 60 + m;
    const nowMinutes = nowIST.getUTCHours() * 60 + nowIST.getUTCMinutes();

    // Appointment expired if its end time has passed
    return appointmentEndMinutes <= nowMinutes;
}

async function _validateProducts(productList, brandId) {
    for (const item of productList) {
        if (!item.productId) return { error: 'productId is required in each product entry', status: 400 };

        const product = await Product.findOne({ where: { id: item.productId, brandId } });
        if (!product) return { error: `Product ${item.productId} not found`, status: 404 };

        if (item.variantId) {
            const variantIdStr = String(item.variantId).trim();
            const variant = await ProductVariant.findOne({
                where: {
                    productId: item.productId,
                    [Op.or]: [
                        { variant_id: variantIdStr },
                        { id: isNaN(Number(variantIdStr)) ? -1 : Number(variantIdStr) },
                    ],
                },
            });
            if (!variant) return { error: `Variant ${item.variantId} does not belong to this product`, status: 404 };
        }
    }
    return null;
}

async function _getCustomerByEmail(email) {
    if (!email?.trim()) return { error: 'Email is required', status: 400 };
    const customer = await Customer.findOne({
        where: { email: email.trim().toLowerCase() },
    });
    if (!customer) return { error: 'No customer found with this email', status: 404 };
    return { customer };
}

async function _getCatalogueByToken(token) {
    // shareToken is a UUID column — a malformed (non-UUID) token throws a
    // raw DB error instead of a clean "not found" if we don't catch it here.
    let catalogue;
    try {
        catalogue = await Catalogue.findOne({ where: { shareToken: token } });
    } catch (e) {
        return { error: 'Invalid or expired token', status: 404 };
    }
    if (!catalogue) {
        return { error: 'Invalid or expired token', status: 404 };
    }
    return { catalogue };
}


export class AppointmentService {

    static async create(body, options = {}) {
        const { token, date, time, note, products } = body;
        // reschedule() se internal call hota hai; customer body se ye set nahi kar sakta
        const rescheduleOf = options.rescheduleOf || null;

        if (!token?.trim()) return { error: 'Token is required', status: 400 };
        if (!date?.trim()) return { error: 'Date is required', status: 400 };
        if (!time?.trim()) return { error: 'Time is required', status: 400 };

        if (!_isValidDate(date)) return { error: 'Invalid date format (YYYY-MM-DD required)', status: 400 };
        if (!_isValidTime(time)) return { error: 'Invalid time format (HH:MM required)', status: 400 };

        const found = await _getCatalogueByToken(token.trim());
        if (found.error) return found;

        const { catalogue } = found;

        // ── Free-time booking ──
        // Customer 10:00–17:00 ke beech koi bhi time chun sakta hai (30 min ki duration).
        // Time kisi staff ki availability window ke andar hona chahiye, aur us staff par overlap nahi.
        const startTime = time.trim().slice(0, 5);
        const endTime = _toHHMM(_toMin(startTime) + SLOT_MINUTES);
        if (!_withinBusinessHours(startTime, endTime)) {
            return { error: 'Booking sirf 10:00 AM se 5:00 PM ke beech ho sakti hai.', status: 400 };
        }
        if (!_isSlotFutureEnough(date.trim(), startTime)) {
            return { error: 'Is time par booking nahi ho sakti. Koi aur time chunein.', status: 400 };
        }

        // Staff availability yahan check nahi hoti. Customer request bhejta hai,
        // staff baad mein accept / reject (naya time suggest) karta hai.

        let productList = [];
        if (products && Array.isArray(products) && products.length > 0) {
            const validErr = await _validateProducts(products, catalogue.brandId);
            if (validErr) return validErr;
            productList = products;
        }


        // ── One active booking per catalogue ──
        // Ek catalogue par ek time par sirf ek pending/confirmed appointment.
        // But if existing appointment's time has passed, auto-close it and allow rebooking.
        const resolvedCatalogueId = catalogue.id;

        const existingActive = await Appointment.findOne({
            where: {
                customerId: catalogue.customerId,
                catalogueId: resolvedCatalogueId,
                status: { [Op.in]: ['pending', 'confirmed'] },
            },
        });

        if (existingActive) {
            // Check if existing appointment is expired (uses endTime, not startTime)
            const isExpired = _isAppointmentExpired(existingActive.date, existingActive.time, existingActive.endTime);

            if (isExpired) {
                // Auto-close expired appointments if not already completed/cancelled/closed
                if (!['completed', 'cancelled', 'closed'].includes(existingActive.status)) {
                    await existingActive.update({ status: 'closed' });
                }
                // If already completed/cancelled/closed, leave as is
            } else {
                // Appointment is still in future — block new booking
                return {
                    error: 'An active appointment already exists for this catalogue.',
                    status: 409,
                };
            }
        }

        // ✅ OPTION C: Use the staff from the selected slot (could be preferred or backup staff)
        // Catalogue ka staff hi assign hota hai; staff accept/reject karega
        const selectedStaffId = catalogue.staffId;

        const appointment = await Appointment.create({
            customerId: catalogue.customerId,
            catalogueId: resolvedCatalogueId,
            date: date.trim(),
            time: startTime,
            endTime,
            note: note?.trim() || null,
            products: productList,
            staffId: selectedStaffId,  // ✅ Can be preferred staff OR backup staff
            storeId: catalogue.storeId,
            brandId: catalogue.brandId,
            rescheduledFromId: rescheduleOf ? rescheduleOf.id : null,
            rescheduleCount: rescheduleOf ? rescheduleOf.rescheduleCount + 1 : 0,
        });

        // Fetch customer name for notification
        const customer = await Customer.findOne({
            where: { id: catalogue.customerId },
            attributes: ['id', 'name']
        });

        const appointmentJson = appointment.toJSON();
        appointmentJson.customerName = customer?.name || null;
        appointmentJson.date = date.trim();

        await _invalidateListCache(catalogue.customerId);
        await _invalidateSlotsCache(catalogue.staffId, date.trim());
        return { data: appointmentJson };
    }

    // ─────────────────────────────────────────────────────────────────────
    // RESCHEDULE — customer, staff reject karne ke baad naya time propose kare
    // Rules:
    //   • Sirf 'rejected' appointment reschedule ho sakti hai
    //   • Har appointment chain mein reschedule MAX_RESCHEDULES baar tak
    //   • Naya time bhi staff ke working hours (slots) mein hona chahiye
    // ─────────────────────────────────────────────────────────────────────
    static async reschedule(body) {
        const { email, appointmentId, date, time, note, products } = body;

        const found = await _getCustomerByEmail(email);
        if (found.error) return found;
        const { customer } = found;

        const original = await Appointment.findOne({ where: { id: appointmentId, customerId: customer.id } });
        if (!original) return { error: 'Appointment not found or does not belong to you', status: 404 };
        if (original.status !== 'rejected') {
            return { error: 'Only a rejected appointment can be rescheduled', status: 409 };
        }
        if (original.rescheduleCount >= MAX_RESCHEDULES) {
            return { error: 'Reschedule limit reached for this appointment', status: 409 };
        }

        const catalogue = await Catalogue.findByPk(original.catalogueId);
        if (!catalogue) return { error: 'Catalogue not found for this appointment', status: 404 };

        return AppointmentService.create(
            { token: catalogue.shareToken, date, time, note, products: products ?? original.products },
            { rescheduleOf: original }
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET AVAILABLE SLOTS
    //
    // Single-date mode  (backward-compatible):
    //   ?token=...&date=YYYY-MM-DD
    //   → returns { date, isAvailable, slots[] }
    //
    // Multi-date mode:
    //   ?token=...&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
    //   → returns { dates: [ { date, isAvailable, slots[] }, ... ] }
    //
    // Filters applied on every date (both modes):
    //   • Blocked dates (admin override isAvailable:false) → hidden
    //   • Weekly-off days → hidden
    //   • Business hours only: slot start >= 10:00 AND slot end <= 17:00
    //   • Past slots + slots within next 10 min (today only) → hidden
    //   • Weekends (Sat/Sun) → ALLOWED if staff has availability
    //
    // Staff Assignment (Option C - Hybrid):
    //   • Customer gets preferred staff's slots first (isPreferred: true)
    //   • If preferred staff unavailable, backup staff's slots shown (isPreferred: false)
    //   • Customer can choose any available staff
    //   • Booking checks for staff double-booking (same staff cannot do 2 jobs at same time)
    //
    // Booking (create) always passes a single `date` so it uses the same
    // _getSlotsForDate helper — no change needed there.
    // ─────────────────────────────────────────────────────────────────────
    static async getAvailableSlots(query) {
        const { token, date, startDate, endDate } = query;

        if (!token?.trim()) return { error: 'Token is required', status: 400 };

        const found = await _getCatalogueByToken(token.trim());
        if (found.error) return found;
        const { catalogue } = found;

        // ── Multi-date mode ───────────────────────────────────────────────
        if (startDate || endDate) {
            if (!startDate?.trim()) return { error: 'startDate is required (YYYY-MM-DD)', status: 400 };
            if (!endDate?.trim())   return { error: 'endDate is required (YYYY-MM-DD)', status: 400 };
            if (!_isValidDate(startDate)) return { error: 'Invalid startDate format (YYYY-MM-DD required)', status: 400 };
            if (!_isValidDate(endDate))   return { error: 'Invalid endDate format (YYYY-MM-DD required)', status: 400 };
            if (startDate > endDate) return { error: 'startDate must be on or before endDate', status: 400 };

            const allDates = _dateRange(startDate.trim(), endDate.trim());
            // Safety cap — max 31 days at once to prevent overload
            if (allDates.length > 31) return { error: 'Date range too large. Maximum 31 days allowed.', status: 400 };

            const redisClient = await getRedisClient();
            const results = [];
            for (const d of allDates) {
                const slotData = await AppointmentService._getSlotsForDate(catalogue, d, redisClient);
                results.push(slotData);
            }
            return { data: { dates: results } };
        }

        // ── Single-date mode (backward-compatible) ────────────────────────
        if (!date?.trim()) return { error: 'date (or startDate + endDate) is required', status: 400 };
        if (!_isValidDate(date)) return { error: 'Invalid date format (YYYY-MM-DD required)', status: 400 };

        const redisClient = await getRedisClient();
        const slotData = await AppointmentService._getSlotsForDate(catalogue, date.trim(), redisClient);
        return { data: slotData };
    }

    // ─────────────────────────────────────────────────────────────────────
    // Internal helper — fetch + filter slots for a single date.
    //
    // Caching strategy:
    //   TODAY  → NO cache. The 10-min buffer changes every minute — caching
    //            would serve already-expired slots until TTL expires.
    //   FUTURE → Redis cache with 5-min TTL to reduce DB load.
    // ─────────────────────────────────────────────────────────────────────
    static async _getSlotsForDate(catalogue, dateStr, redisClient) {
        // ── Past date filter ──────────────────────────────────────────────
        const today = _todayStr();
        if (dateStr < today) {
            return { date: dateStr, isAvailable: false, slots: [], reason: 'past_date' };
        }

        const isToday = dateStr === today;
        // STORE-LEVEL cache key (not staff-level, not brand-level)
        const cacheKey = `cs:appointments:slots:store:${catalogue.storeId}:${dateStr}`;

        if (!isToday) {
            // Future date: use Redis cache
            const cached = await redisClient.get(cacheKey);
            if (cached) {
                console.log(`Cache [${cacheKey}]: ✅ HIT (Redis)`);
                return JSON.parse(cached);
            }
            console.log(`Cache [${cacheKey}]: ❌ MISS (DB)`);
        } else {
            // Today: always skip cache — compute fresh every request
            console.log(`Cache [${cacheKey}]: ⏩ SKIP (today — always fresh from DB)`);
        }

        // 1) Specific date override rows — STORE-LEVEL (all staff in store)
        const dateRows = await StaffAvailability.findAll({
            where: { storeId: catalogue.storeId, specificDate: dateStr },
        });

        // Blocked override
        const dateBlocked = dateRows.find((r) => r.isAvailable === false);
        if (dateBlocked) {
            const result = {
                date: dateStr,
                isAvailable: false,
                slots: [],
                reason: 'blocked',
                message: 'This date is blocked. Bookings are not available on this date.',
            };
            if (!isToday) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
            return result;
        }

        if (!dateRows.length) {
            // No specific override — check if ANY staff in store is available on this weekday
            const weekday = _dayOfWeek(dateStr);
            // Check if there's at least one available staff for this weekday in the store
            const availableStaffOnWeekday = await StaffAvailability.findOne({
                where: { storeId: catalogue.storeId, dayOfWeek: weekday, isAvailable: true },
            });
            if (!availableStaffOnWeekday) {
                const result = {
                    date: dateStr,
                    isAvailable: false,
                    slots: [],
                    reason: 'no_available_staff',
                    message: 'No staff available on this day. Bookings are not available.',
                };
                if (!isToday) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
                return result;
            }

            const result = { date: dateStr, isAvailable: false, slots: [], reason: 'no_slots' };
            if (!isToday) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
            return result;
        }

        // 2) Build raw slot list from availability rows
        let allSlots = dateRows.map((row) => ({
            startTime: row.startTime.slice(0, 5),
            endTime:   row.endTime.slice(0, 5),
        }));
        allSlots.sort((a, b) => a.startTime.localeCompare(b.startTime));

        // 3) Business-hours filter (10:00 – 17:00)
        allSlots = allSlots.filter((s) => _withinBusinessHours(s.startTime, s.endTime));

        // 4) Past / 10-min buffer filter
        allSlots = allSlots.filter((s) => _isSlotFutureEnough(dateStr, s.startTime));

        // 5) Already booked (pending/confirmed) appointments for STORE on this day
        // (show all bookings in store to indicate which slots are taken)
        const bookedAppointments = await Appointment.findAll({
            where: {
                storeId: catalogue.storeId,
                date: dateStr,
                status: { [Op.in]: ['pending', 'confirmed'] },
            },
            attributes: ['time', 'customerId', 'catalogueId', 'products'],
            include: [
                {
                    model: Customer,
                    as: 'customer',
                    attributes: ['name'],
                },
                {
                    model: Catalogue,
                    as: 'catalogue',
                    attributes: ['id', 'name'],
                },
            ],
        });

        // 6) Mark booked slots with ALL booking details (multiple customers can book same slot)
        const slots = allSlots.map((s) => {
            const bookedApps = bookedAppointments.filter((a) => a.time.slice(0, 5) === s.startTime);
            // Find which staff member this slot belongs to
            const staffForSlot = dateRows.find(
                (row) => row.startTime.slice(0, 5) === s.startTime && row.endTime.slice(0, 5) === s.endTime
            );
            return {
                ...s,
                staffId: staffForSlot?.staffId,  // ✅ NEW: Which staff has this slot
                isPreferred: staffForSlot?.staffId === catalogue.staffId,  // ✅ NEW: Is this the preferred staff?
                isBooked: bookedApps.length > 0,
                bookedBy: bookedApps.map((a) => ({
                    customerId: a.customerId,
                    customerName: a.customer?.name,
                    catalogueId: a.catalogueId,
                    catalogueName: a.catalogue?.name,
                    staffId: a.staffId,  // ✅ NEW: Which staff handled this booking
                    productIds: (Array.isArray(a.products) ? a.products.map((p) => p.productId) : []),
                })),
                bookedByCustomer: bookedApps.map((a) => a.customer?.name),
            };
        });

        const hasSlots = slots.length > 0;
        const result = { date: dateStr, isAvailable: hasSlots, slots };
        // Only cache future dates — today is always computed fresh (no cache)
        if (!isToday) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
        return result;
    }

    static async getAll(query) {
        let { token, date, status, search } = query;

        const found = await _getCatalogueByToken(token);
        if (found.error) return found;
        const { catalogue } = found;

        const normalizedSearch = search ? String(search).trim() : '';
        const cacheKey = `cs:appointments:all:${catalogue.id}:${catalogue.customerId}:${date || ''}:${status || ''}:${normalizedSearch}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);

        if (cached) {
            console.log(`Cache [${cacheKey}]: ✅ HIT (Redis)`);
            return { data: JSON.parse(cached) };
        }

        console.log(`Cache [${cacheKey}]: ❌ MISS (DB)`);

        const whereClause = { customerId: catalogue.customerId, catalogueId: catalogue.id };
        if (status) whereClause.status = status;
        if (date) whereClause.date = date;

        const includeClause = [
            { model: Customer, as: 'customer', attributes: ['id', 'name', 'email', 'phone'] },
            { model: User, as: 'staff', attributes: ['id', 'name', 'email', 'phone', 'userType'] }
        ];

        if (normalizedSearch && normalizedSearch.length > 0) {
            whereClause[Op.or] = [
                { '$customer.name$': { [Op.iLike]: `%${normalizedSearch}%` } },
                { '$staff.name$': { [Op.iLike]: `%${normalizedSearch}%` } }
            ];
        }

        const { rows, count } = await Appointment.findAndCountAll({
            where: whereClause,
            include: includeClause,
            order: [['createdAt', 'DESC']],
            subQuery: false,
            distinct: true,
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

        const result = { rows, count };
        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
        return { data: result };
    }
    // }

    // MICRO-N-006 fix: token is now required and enforced — without it, any
    // valid appointment id (even a guessed/incremented one) could be read
    // regardless of who it actually belongs to.
    static async getById(id, token) {
        if (!token?.trim()) return { error: 'Token is required', status: 400 };

        const found = await _getCatalogueByToken(token.trim());
        if (found.error) return found;
        const { catalogue } = found;

        const cacheKey = `cs:appointments:${id}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);

        let result;
        if (cached) {
            console.log(`Cache [${cacheKey}]: ✅ HIT (Redis)`);
            result = JSON.parse(cached);
        } else {
            console.log(`Cache [${cacheKey}]: ❌ MISS (DB)`);
            result = await AppointmentService._loadAndCacheById(id, cacheKey, redisClient);
            if (!result) return result;
        }

        // Ownership check — this appointment must belong to the customer
        // this token resolves to.
        if (result.customerId !== catalogue.customerId) {
            return { error: 'You do not have access to this appointment', status: 403 };
        }

        return result;
    }

    static async _loadAndCacheById(id, cacheKey, redisClient) {
        const appointment = await Appointment.findOne({
            where: { id },
            include: [
                { model: Customer, as: 'customer', attributes: ['id', 'name', 'email', 'phone', 'address'] },
                { model: User, as: 'staff', attributes: ['id', 'name', 'email', 'phone', 'userType'] },
                { model: Catalogue, as: 'catalogue', attributes: ['id', 'name', 'note'] },
            ],
        });

        if (!appointment) return appointment;
        const rawProducts = Array.isArray(appointment.products) ? appointment.products : [];
        const items = [];
        for (const item of rawProducts) {
            const product = await Product.findOne({
                where: { id: item.productId },
                // attributes: ['id', 'title', 'images'],
            });

            let variant = null;
            if (item.variantId) {
                const variantIdStr = String(item.variantId).trim();
                variant = await ProductVariant.findOne({
                    where: {
                        productId: item.productId,
                        [Op.or]: [
                            { variant_id: variantIdStr },
                            { id: isNaN(Number(variantIdStr)) ? -1 : Number(variantIdStr) },
                        ],
                    },
                    // attributes: ['id', 'variant_id', 'title', 'sku', 'price', 'images'],
                });
            } else {
                // Only use fallback if NO variantId was provided
                variant = await ProductVariant.findOne({
                    where: { productId: item.productId },
                    // attributes: ['id', 'variant_id', 'title', 'sku', 'price', 'images'],
                    order: [['id', 'ASC']],
                });
            }

            const realVariantId = variant?.variant_id || (variant?.id ? String(variant.id) : null);

            const variantImages = variant?.images || [];
            const productImages = product?.images || [];
            const firstImage = (Array.isArray(variantImages) && variantImages.length > 0)
                ? variantImages[0]
                : (Array.isArray(productImages) && productImages.length > 0 ? productImages[0] : null);

            console.log(`[Appointment Item] Product ${item.productId} - variant images:`, variantImages, '| product images:', productImages, '| firstImage:', firstImage);

            items.push({
                variantId: realVariantId,
                title: variant?.title || product?.title || null,
                variantTitle: variant?.title || product?.title || null,
                sku: variant?.sku || product?.sku || null,
                quantity: item.quantity || 1,
                price: variant?.price != null ? String(variant.price) : (product?.price != null ? String(product.price) : null),
                image: firstImage,
            });
        }

        const result = appointment.toJSON();
        delete result.products;
        delete result.staffId;
        result.items = items;
        result.catalogueNote = result.catalogue?.note || null;

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
        return result;
    }

    static async getByEmail(email, token) {
        const catalogueResult = await _getCatalogueByToken(token);
        if (catalogueResult.error) return catalogueResult;
        const { catalogue } = catalogueResult;

        // Get customer directly from catalogue.customerId (already verified via shareToken)
        const customer = await Customer.findOne({
            where: { id: catalogue.customerId, isActive: true }
        });
        if (!customer) {
            return { error: 'Customer not found', status: 404 };
        }

        // Verify email matches as security check
        if (email && customer.email && customer.email.toLowerCase() !== email.trim().toLowerCase()) {
            return { error: 'Email does not match your customer record', status: 403 };
        }

        const appointments = await Appointment.findAll({
            where: { customerId: customer.id, catalogueId: catalogue.id },
            include: [{ model: Customer, as: 'customer', attributes: ['id', 'name', 'email', 'phone'] }],
            order: [['date', 'ASC'], ['time', 'ASC']],
        });

        return { data: { customer, appointments } };
    }

    static async update(id, body) {
        const { email, date, time, note, products, status } = body;

        const found = await _getCustomerByEmail(email);
        if (found.error) return found;
        const { customer } = found;

        const appointment = await Appointment.findOne({ where: { id, customerId: customer.id } });
        if (!appointment) return { error: 'Appointment not found or does not belong to you', status: 404 };

        const updates = {};

        if (date?.trim()) {
            if (!_isValidDate(date)) return { error: 'Invalid date format (YYYY-MM-DD required)', status: 400 };
            updates.date = date.trim();
        }
        if (time?.trim()) {
            if (!_isValidTime(time)) return { error: 'Invalid time format (HH:MM required)', status: 400 };
            updates.time = time.trim();
        }
        if (note !== undefined) updates.note = note?.trim() || null;

        if (status) {
            // Customer sirf apni appointment cancel kar sakta hai.
            // Confirm/reject/complete staff karta hai.
            if (status !== 'cancelled') {
                return { error: 'You can only cancel an appointment', status: 400 };
            }
            updates.status = status;
        }

        if (products !== undefined) {
            if (!Array.isArray(products)) return { error: 'Products must be an array', status: 400 };
            if (products.length > 0) {
                const validErr = await _validateProducts(products, customer.brandId);
                if (validErr) return validErr;
            }
            updates.products = products;
        }

        const oldDate = appointment.date;

        await appointment.update(updates);
        await _invalidateListCache(customer.id);
        await _invalidateOneCache(id);
        await _invalidateSlotsCache(customer.staffId, oldDate);
        if (updates.date && updates.date !== oldDate) {
            await _invalidateSlotsCache(customer.staffId, updates.date);
        }
        return { data: appointment };
    }

    static async delete(id, email, token) {
        const catalogueResult = await _getCatalogueByToken(token);
        if (catalogueResult.error) return catalogueResult;
        const { catalogue } = catalogueResult;

        // Get customer directly from catalogue.customerId (already verified via shareToken)
        const customer = await Customer.findOne({
            where: { id: catalogue.customerId, isActive: true }
        });
        if (!customer) {
            return { error: 'Customer not found', status: 404 };
        }

        // Verify email matches as security check
        if (email && customer.email && customer.email.toLowerCase() !== email.trim().toLowerCase()) {
            return { error: 'Email does not match your customer record', status: 403 };
        }

        const appointment = await Appointment.findOne({ where: { id, customerId: customer.id } });
        if (!appointment) return { error: 'Appointment not found or does not belong to you', status: 404 };

        await appointment.destroy();
        await _invalidateListCache(customer.id);
        await _invalidateOneCache(id);
        await _invalidateSlotsCache(customer.staffId, appointment.date);
        return { success: true };
    }
}