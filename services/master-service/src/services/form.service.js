import { Op } from 'sequelize';
import { ContactForm, User } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { EnsNotificationService } from './notification.service.js';

const CACHE_TTL = 300;

export class ContactFormService {

    // ─────────────────────────────────────────────────────────────────────
    // CACHE HELPERS
    // ─────────────────────────────────────────────────────────────────────
    static async _invalidateListCache() {
        const redisClient = await getRedisClient();
        const keys = await redisClient.keys('contact_forms:all:*');
        if (keys.length) await redisClient.del(keys);
    }

    static async _invalidateOneCache(id) {
        const redisClient = await getRedisClient();
        const keys = await redisClient.keys(`contact_forms:${id}:*`);
        if (keys.length) await redisClient.del(keys);
    }

    // ─────────────────────────────────────────────────────────────────────
    // CREATE
    // ─────────────────────────────────────────────────────────────────────
    static async create(body, req) {
        const { name, email, contactNumber, companyName, notes, reason } = body;

        // Required field validation
        if (!name?.trim()) return { error: 'Name is required', status: 400 };
        if (!email?.trim()) return { error: 'Email is required', status: 400 };
        if (!contactNumber?.trim()) return { error: 'Contact number is required', status: 400 };

        // ✅ Length validation
        if (name.trim().length > 100) {
            return { error: 'Name cannot exceed 100 characters', status: 400 };
        }
        if (email.trim().length > 255) {
            return { error: 'Email cannot exceed 255 characters', status: 400 };
        }
        if (companyName?.trim()?.length > 100) {
            return { error: 'Company name cannot exceed 100 characters', status: 400 };
        }
        if (notes?.trim()?.length > 5000) {
            return { error: 'Notes cannot exceed 5000 characters', status: 400 };
        }

        // Email format check
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email.trim())) {
            return { error: 'Invalid email format', status: 400 };
        }

        // ✅ Contact number — India specific: 10 digits (6-9 start) or +91 prefix
        const cleanPhoneNumber = contactNumber.trim().replace(/[\s\-]/g, '');
        const phoneRegex = /^(\+91)?[6-9]\d{9}$/;
        if (!phoneRegex.test(cleanPhoneNumber)) {
            return { error: 'Invalid contact number. Must be 10 digits (starting with 6-9) or +91 followed by 10 digits', status: 400 };
        }

        // Logged-in user context (optional — null for public forms)
        const userId = req.user?.userId ?? null;
        let brandId = req.user?.brandId ?? (body.brandId ? Number(body.brandId) : null);
        const parentId = req.user?.parentId ?? (body.parentId ? Number(body.parentId) : 1);

        // Auto-detect brandId from companyName if not provided
        if (!brandId && companyName?.trim()) {
            const matchedBrand = await User.findOne({
                where: {
                    parentId: 1,
                    userType: { [Op.ne]: 'ens' },
                    name: { [Op.iLike]: companyName.trim() },
                },
                attributes: ['id'],
            });
            if (matchedBrand) {
                brandId = matchedBrand.id;
            }
        }

        const entry = await ContactForm.create({
            name: name.trim(),
            email: email.trim().toLowerCase(),
            contactNumber: cleanPhoneNumber,
            companyName: companyName?.trim() || null,
            notes,
            reason,
            brandId,
            parentId,
            createdBy: userId,
            updatedBy: userId,
        });

        await ContactFormService._invalidateListCache();

        // 🔔 Trigger ENS Notification
        await EnsNotificationService.createNotification({
            module: 'Contact Requests',
            event: 'contact:created',
            title: `New Contact Request from ${entry.companyName || entry.name}`,
            message: `${entry.name} from ${entry.companyName || 'Not provided'} has submitted an inquiry.\n\nReason: ${entry.reason || 'Not specified'}\nContact: ${entry.contactNumber || entry.email}\n${entry.notes ? `Notes: ${entry.notes}` : ''}`,
            data: {
                id: entry.id,
                name: entry.name,
                email: entry.email,
                contactNumber: entry.contactNumber,
                companyName: entry.companyName,
                reason: entry.reason,
                notes: entry.notes,
            },
            actorId: userId,
            actorEmail: req.user?.email || null,
        });

        return { data: entry };
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET ALL
    // ─────────────────────────────────────────────────────────────────────
    static async getAll(req) {
        let { page = 1, limit = 10, search, isActive, brandId: queryBrandId } = req.query;
        page = Number(page);
        limit = Number(limit);
        if (search?.trim()) page = 1;
        const offset = (page - 1) * limit;

        const { userType, userId, brandId } = req.user;

        const cacheKey = `contact_forms:all:${userType}:${userId}:${page}:${limit}:${search?.trim() || ''}:${isActive ?? ''}:${queryBrandId ?? ''}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const whereClause = {};

        if (userType === 'super_admin') {
            whereClause.brandId = userId;
        } else if (queryBrandId) {
            whereClause.brandId = Number(queryBrandId);
        }

        if (isActive !== undefined) whereClause.isActive = isActive === 'true';

        if (search?.trim()) {
            whereClause[Op.or] = [
                { name: { [Op.iLike]: `%${search.trim()}%` } },
                { email: { [Op.iLike]: `%${search.trim()}%` } },
                { companyName: { [Op.iLike]: `%${search.trim()}%` } },
            ];
        }

        const { count, rows } = await ContactForm.findAndCountAll({
            where: whereClause,
            order: [['createdAt', 'DESC']],
            limit,
            offset,
        });

        // Attach brand details to each demo request row
        const brandIds = [...new Set(rows.map((r) => r.brandId).filter(Boolean))];
        const brands = brandIds.length > 0
            ? await User.findAll({
                where: { id: { [Op.in]: brandIds } },
                attributes: ['id', 'name', 'email', 'phone'],
            })
            : [];
        const brandMap = Object.fromEntries(brands.map((b) => [b.id, b]));

        const rowsWithBrand = rows.map((r) => ({
            ...r.toJSON(),
            brand: brandMap[r.brandId] || null,
        }));

        const result = {
            totalRecords: count,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            limit,
            data: rowsWithBrand,
        };

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
        return result;
    }

    // ─────────────────────────────────────────────────────────────────────
    // GET BY ID
    // ─────────────────────────────────────────────────────────────────────
    static async getById(id, req) {
        const { userType, userId } = req.user;

        const cacheKey = `contact_forms:${id}:${userId}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const whereClause = { id };
        if (userType === 'super_admin') whereClause.brandId = userId;

        const entry = await ContactForm.findOne({ where: whereClause });
        if (entry) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(entry));
        return entry;
    }

    // ─────────────────────────────────────────────────────────────────────
    // UPDATE
    // ─────────────────────────────────────────────────────────────────────
    static async update(id, body, req) {
        const { userType, userId } = req.user;

        const whereClause = { id };
        if (userType === 'super_admin') whereClause.brandId = userId;

        const entry = await ContactForm.findOne({ where: whereClause });
        if (!entry) return { error: 'Record not found or access denied', status: 404 };

        const { name, email, contactNumber, companyName, notes, isActive } = body;

        // ✅ Length validation for all fields
        if (name?.trim()?.length > 100) {
            return { error: 'Name cannot exceed 100 characters', status: 400 };
        }
        if (email?.trim()?.length > 255) {
            return { error: 'Email cannot exceed 255 characters', status: 400 };
        }
        if (companyName?.trim()?.length > 100) {
            return { error: 'Company name cannot exceed 100 characters', status: 400 };
        }
        if (notes?.trim()?.length > 5000) {
            return { error: 'Notes cannot exceed 5000 characters', status: 400 };
        }

        // Email format validate if provided
        if (email) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email.trim())) {
                return { error: 'Invalid email format', status: 400 };
            }
        }

        // ✅ Phone validate if provided — India specific
        let cleanPhoneNumber = null;
        if (contactNumber) {
            cleanPhoneNumber = contactNumber.trim().replace(/[\s\-]/g, '');
            const phoneRegex = /^(\+91)?[6-9]\d{9}$/;
            if (!phoneRegex.test(cleanPhoneNumber)) {
                return { error: 'Invalid contact number. Must be 10 digits (starting with 6-9) or +91 followed by 10 digits', status: 400 };
            }
        }

        const updateData = { updatedBy: userId };
        if (name !== undefined) updateData.name = name.trim();
        if (email !== undefined) updateData.email = email.trim().toLowerCase();
        if (contactNumber !== undefined) updateData.contactNumber = cleanPhoneNumber;
        if (companyName !== undefined) updateData.companyName = companyName?.trim() || null;
        if (notes !== undefined) updateData.notes = notes.trim();
        if (isActive !== undefined) updateData.isActive = isActive;
        if (body.brandId !== undefined && userType === 'ens') {
            updateData.brandId = body.brandId ? Number(body.brandId) : null;
        }

        await ContactForm.update(updateData, { where: { id } });

        await ContactFormService._invalidateOneCache(id);
        await ContactFormService._invalidateListCache();

        const updated = await ContactForm.findOne({ where: { id } });

        // 🔔 Trigger ENS Notification
        if (updated) {
            await EnsNotificationService.createNotification({
                module: 'Contact Requests',
                event: 'contact:updated',
                title: 'Contact Request Updated',
                message: `Contact request for ${updated.name} (${updated.companyName || 'No Company'}) was updated`,
                data: { id: updated.id, name: updated.name, companyName: updated.companyName },
                actorId: userId,
                actorEmail: req.user?.email || null,
            });
        }

        return { data: updated };
    }

    // ─────────────────────────────────────────────────────────────────────
    // DELETE (soft delete — isActive = false)
    // ─────────────────────────────────────────────────────────────────────
    static async delete(id, req) {
        const { userType, userId } = req.user;

        const whereClause = { id };
        if (userType === 'super_admin') whereClause.brandId = userId;

        const entry = await ContactForm.findOne({ where: whereClause });
        if (!entry) return { error: 'Record not found or access denied', status: 404 };

        await ContactForm.update({ isActive: false, updatedBy: userId }, { where: { id } });

        await ContactFormService._invalidateOneCache(id);
        await ContactFormService._invalidateListCache();

        // 🔔 Trigger ENS Notification
        await EnsNotificationService.createNotification({
            module: 'Contact Requests',
            event: 'contact:deleted',
            title: 'Contact Request Deleted',
            message: `Contact request for ${entry.name} (${entry.companyName || 'No Company'}) was deleted`,
            data: { id: entry.id, name: entry.name, companyName: entry.companyName },
            actorId: userId,
            actorEmail: req.user?.email || null,
        });

        return { data: null };
    };

    // ─────────────────────────────────────────────────────────────────────
    // ENS UPDATE
    // ─────────────────────────────────────────────────────────────────────
    static async updateByEns(id, body, req) {
        const { userId } = req.user;

        const entry = await ContactForm.findOne({ where: { id } });
        if (!entry) return { error: 'Record not found', status: 404 };

        const { contacted, internalNotes, brandId } = body;

        // Kam se kam ek field toh dena chahiye
        if (contacted === undefined && internalNotes === undefined && brandId === undefined) {
            return { error: 'At least one of contacted, internalNotes, or brandId is required', status: 400 };
        }

        // contacted must be a boolean
        if (contacted !== undefined && typeof contacted !== 'boolean') {
            return { error: 'contacted must be true or false', status: 400 };
        }

        // Validate brandId if provided
        if (brandId !== undefined && brandId !== null) {
            const brandExists = await User.findOne({
                where: { id: Number(brandId), parentId: 1, userType: { [Op.ne]: 'ens' } },
            });
            if (!brandExists) {
                return { error: 'Invalid brandId. Brand not found', status: 404 };
            }
        }

        const updateData = { updatedBy: userId };
        if (contacted !== undefined) updateData.contacted = contacted;
        if (internalNotes !== undefined) updateData.internalNotes = internalNotes?.trim() ?? null;
        if (brandId !== undefined) updateData.brandId = brandId ? Number(brandId) : null;

        await ContactForm.update(updateData, { where: { id } });

        await ContactFormService._invalidateOneCache(id);
        await ContactFormService._invalidateListCache();

        const updated = await ContactForm.findOne({ where: { id } });

        // 🔔 Trigger ENS Notification
        if (updated) {
            await EnsNotificationService.createNotification({
                module: 'Contact Requests',
                event: 'contact:status_updated',
                title: 'Contact Status Updated',
                message: `Inquiry from ${updated.name} (${updated.companyName || 'No Company'}) was updated${contacted !== undefined ? ` (Contacted: ${contacted ? 'Yes' : 'No'})` : ''}${brandId !== undefined ? ` (Brand ID: ${brandId})` : ''}`,
                data: { id: updated.id, name: updated.name, companyName: updated.companyName, contacted: updated.contacted, brandId: updated.brandId },
                actorId: userId,
                actorEmail: req.user?.email || null,
            });
        }

        return { data: updated };
    }
}