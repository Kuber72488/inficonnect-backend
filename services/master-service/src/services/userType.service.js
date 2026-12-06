import { Op } from 'sequelize';
import { UserType, User } from '../../../../shared/models/index.js';

export class UserTypeService {

    // GET ALL
    static async getAll(req) {
        let { page = 1, limit = 10, search, isActive } = req.query;
        page = Number(page);
        limit = Number(limit);
        if (search?.trim()) page = 1;
        const offset = (page - 1) * limit;

        const currentUserType = req.user?.userType;
        const brandId = req.user?.brandId;

        const andConditions = [{ name: { [Op.ne]: 'ens' } }];

        if (currentUserType) {
            andConditions.push({ name: { [Op.ne]: currentUserType } });
        }

        // ⭐ Brand-scoped: show only custom user types for this brand (filter by brandId not createdBy,
        // so two admins of same brand can see each other's custom types)
        if (brandId) {
            andConditions.push({ brandId });
        }

        if (search?.trim()) {
            andConditions.push({
                [Op.or]: [
                    { name: { [Op.iLike]: `%${search.trim()}%` } },
                    { label: { [Op.iLike]: `%${search.trim()}%` } },
                ],
            });
        }

        if (isActive !== undefined) {
            andConditions.push({ isActive: isActive === 'true' });
        }

        const whereClause = { [Op.and]: andConditions };

        const { count, rows } = await UserType.findAndCountAll({
            where: whereClause,
            order: [['hierarchy', 'ASC'], ['createdAt', 'DESC']],
            limit,
            offset,
        });

        return {
            totalRecords: count,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            limit,
            data: rows,
        };
    }

    // GET BY ID
    static async getById(id) {
        return UserType.findOne({ where: { id } });
    }

    // CREATE — ab 'hierarchy' bhi accept karta hai
    static async create({ name, label, description, hierarchy }, req) {
        const userId = req.user?.userId;
        const brandId = req.user?.brandId;
        const cleanName = name?.trim().toLowerCase().replace(/\s+/g, '_');

        if (!cleanName) return { error: 'name is required', status: 400 };

        // ⭐ Uniqueness now scoped to brand — "floor_manager" can exist in both Brand A and B
        // System reserved names (ens/super_admin) remain globally reserved with brandId: null
        const existing = await UserType.findOne({ where: { name: cleanName, brandId: brandId ?? null } });
        if (existing) return { error: 'User type already exists for this brand', status: 409 };

        const superAdminType = await UserType.findOne({ where: { name: 'super_admin' } });
        const minHierarchy = (superAdminType?.hierarchy ?? 1) + 1;

        let finalHierarchy = Number.isFinite(Number(hierarchy)) ? Number(hierarchy) : minHierarchy;
        if (finalHierarchy < minHierarchy) finalHierarchy = minHierarchy;

        const userType = await UserType.create({
            name: cleanName,
            label: label?.trim() || cleanName,
            description,
            hierarchy: finalHierarchy,
            isSystem: false,
            brandId: brandId ?? null,
            createdBy: userId || null,
            updatedBy: userId || null,
        });

        return { data: userType };
    }

    // UPDATE
    static async update(id, { label, description, isActive, hierarchy }, req) {
        const userId = req.user?.userId;
        const brandId = req.user?.brandId;

        const userType = await UserType.findOne({ where: { id } });
        if (!userType) return { error: 'User type not found', status: 404 };

        // ⭐ Custom (non-system) types belong to one brand — block cross-brand edits
        if (!userType.isSystem && brandId && userType.brandId !== brandId) {
            return { error: 'User type not found', status: 404 };
        }

        if (userType.isSystem && isActive === false) {
            return { error: 'System user type cannot be deactivated', status: 403 };
        }

        let finalHierarchy = hierarchy;
        if (hierarchy !== undefined && !userType.isSystem) {
            const superAdminType = await UserType.findOne({ where: { name: 'super_admin' } });
            const minHierarchy = (superAdminType?.hierarchy ?? 1) + 1;
            finalHierarchy = Number(hierarchy) < minHierarchy ? minHierarchy : Number(hierarchy);
        } else if (hierarchy !== undefined && userType.isSystem) {
            finalHierarchy = undefined;
        }

        await UserType.update(
            {
                ...(label !== undefined && { label }),
                ...(description !== undefined && { description }),
                ...(isActive !== undefined && { isActive }),
                ...(finalHierarchy !== undefined && { hierarchy: finalHierarchy }),
                updatedBy: userId || null,
            },
            { where: { id } }
        );

        return { data: await UserType.findOne({ where: { id } }) };
    }

    // DELETE
    static async delete(id, req) {
        const brandId = req?.user?.brandId;
        const userType = await UserType.findOne({ where: { id } });
        if (!userType) return { error: 'User type not found', status: 404 };

        // ⭐ Same brand-ownership check as update() — can't delete another brand's type
        if (!userType.isSystem && brandId && userType.brandId !== brandId) {
            return { error: 'User type not found', status: 404 };
        }

        if (userType.isSystem) {
            return { error: 'System user type cannot be deleted', status: 403 };
        }

        const inUse = await User.count({ where: { userType: userType.name } });
        if (inUse > 0) {
            return { error: `Cannot delete — ${inUse} user(s) are using this type`, status: 409 };
        }

        await UserType.destroy({ where: { id } });
        return { data: null };
    }
}