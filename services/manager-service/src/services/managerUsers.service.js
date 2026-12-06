import bcrypt from 'bcryptjs';
import { Op } from 'sequelize';
import { User, Role, UserRole, Permission, Module, UserType, StoreUser } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { RESERVED_USER_TYPES, getEffectiveAllowedUserTypes } from '../../../../shared/utils/userTypeGuards.js';

async function _invalidateUserPermissionsCache(userId) {
    const redisClient = await getRedisClient();
    await redisClient.del(`permissions:${userId}`);
}

async function _validateRoleBelongsToBrand(roleId, brandId) {
    const role = await Role.findOne({
        where: { id: roleId, brandId },
    });
    return !!role;
}

async function _getUserAllowedModuleIds(userId) {
    const userRoles = await UserRole.findAll({
        where: { userId },
        include: [{
            model: Role,
            as: 'role',
            include: [{
                model: Permission,
                as: 'permissions',
                attributes: ['moduleId', 'canRead', 'canWrite', 'canUpdate', 'canDelete'],
            }],
        }],
    });

    const moduleIds = new Set();
    userRoles.forEach(ur => {
        ur.role?.permissions?.forEach(p => {
            if (p.canRead || p.canWrite || p.canUpdate || p.canDelete) {
                moduleIds.add(p.moduleId);
            }
        });
    });
    return moduleIds;
}

function _filterPermissionsByAllowedModules(data, allowedModuleIds) {
    if (!data) return data;

    const copy = JSON.parse(JSON.stringify(data));

    if (copy.roles && Array.isArray(copy.roles)) {
        copy.roles.forEach(role => {
            if (role.permissions && Array.isArray(role.permissions)) {
                role.permissions = role.permissions.filter(perm =>
                    allowedModuleIds.has(perm.moduleId)
                );
            }
        });
    }

    if (copy.permissions && Array.isArray(copy.permissions)) {
        copy.permissions = copy.permissions.filter(perm =>
            allowedModuleIds.has(perm.moduleId)
        );
    }

    return copy;
}

export class AdminUsersService {

    // ── CREATE STAFF (super_admin and manager only) ──
    static async createStaff(body, req) {
        const { name, email, password, roleId, phone } = body;
        const { userId: actorId, brandId, userType: actorType } = req.user;

        // Only super_admin and manager can create staff
        if (actorType !== 'super_admin' && actorType !== 'manager' && actorType !== 'ens') {
            return { error: 'Only super_admin and manager can create staff', status: 403 };
        }

        if (!name?.trim() || !email?.trim() || !phone?.trim() || !password || !roleId) {
            return { error: 'name, email, password and roleId are required', status: 400 };
        }

        const role = await Role.findOne({ where: { id: roleId, brandId, isActive: true } });
        if (!role) return { error: 'Role not found or does not belong to your brand', status: 404 };

        const cleanUserType = String(role.type || '').trim().toLowerCase();
        if (!cleanUserType) return { error: 'Selected role has no linked user type', status: 400 };

        if (RESERVED_USER_TYPES.includes(cleanUserType)) {
            return { error: `userType '${cleanUserType}' is reserved and cannot be assigned from here`, status: 403 };
        }
        if (actorType !== 'super_admin' && actorType !== 'ens') {
            const { restricted, allowedTypes } = await getEffectiveAllowedUserTypes(actorId, 'Staff', 'canWrite');
            if (restricted && !allowedTypes.includes(cleanUserType)) {
                return {
                    error: `You can only create staff with these roles: ${allowedTypes.join(', ')}`,
                    status: 403,
                };
            }
        }

        // Check email uniqueness WITHIN THIS BRAND only (allow same email in different brands)
        const existing = await User.findOne({
            where: {
                email: email.trim().toLowerCase(),
                brandId: brandId  // ← Brand-scoped uniqueness
            },
        });
        if (existing) return { error: 'Email already registered in this brand', status: 409 };

        const cleanPhone = phone.trim();
        // Check phone uniqueness WITHIN THIS BRAND only (allow same phone in different brands)
        const existingPhone = await User.findOne({
            where: {
                phone: cleanPhone,
                brandId: brandId  // ← Brand-scoped uniqueness
            }
        });
        if (existingPhone) return { error: 'Phone number already registered in this brand', status: 409 };


        const hash = await bcrypt.hash(password, 12);

        try {
            const staff = await User.create({
                name: name.trim(),
                email: email.trim().toLowerCase(),
                password: hash,
                phone: cleanPhone,
                userType: cleanUserType,
                brandId,
                parentId: actorId,
                createdBy: actorId,
                updatedBy: actorId,
            });

            await UserRole.create({
                userId: staff.id,
                roleId: Number(roleId),
                assignedBy: actorId,
            });

            const { password: _, ...staffData } = staff.toJSON();
            return { data: { ...staffData, roleId: Number(roleId) } };
        } catch (err) {
            console.error('createStaff error:', {
                name: err.name,
                message: err.message,
                fields: err.fields,
                email: email?.toLowerCase(),
                phone: cleanPhone,
                brandId
            });

            // Handle Sequelize unique constraint errors
            if (err.name === 'SequelizeUniqueConstraintError') {
                const fields = Object.keys(err.fields || {});
                const field = fields[0];
                const fieldLabel = field === 'email' ? 'Email' : field === 'phone' ? 'Phone' : field;
                return {
                    error: `${fieldLabel} already exists in this brand`,
                    status: 409
                };
            }

            // Re-throw other errors to be caught by controller
            throw err;
        }
    }

    // ── GET ASSIGNABLE ROLES (Add-Staff "Role" dropdown ke liye) ────────
    static async getAssignableRoles(req) {
        const { userId, brandId, userType: actorType } = req.user;
        const isSuperAdmin = actorType === 'super_admin' || actorType === 'ens';

        let typeFilter = null; // null = koi restriction nahi (sab non-reserved types)
        if (!isSuperAdmin) {
            const { restricted, allowedTypes } = await getEffectiveAllowedUserTypes(userId, 'Staff', 'canWrite');
            if (restricted) {
                if (!allowedTypes.length) return [];
                typeFilter = allowedTypes;
            }
        }

        const whereClause = { brandId, isActive: true };
        if (typeFilter) {
            whereClause.type = { [Op.in]: typeFilter };
        } else {
            whereClause.type = { [Op.notIn]: RESERVED_USER_TYPES };
        }

        return await Role.findAll({
            where: whereClause,
            attributes: ['id', 'name', 'type'],
            order: [['name', 'ASC']],
        });
    }

    // ── GET ALL STAFF (dynamic userType-scoped) ────────────────────────
    static async getAllStaff(req) {
        let { page = 1, limit = 10, search, isActive } = req.query;
        page = Number(page);
        limit = Number(limit);
        if (search?.trim()) page = 1;
        const offset = (page - 1) * limit;

        const { brandId, userId, userType } = req.user;

        const whereClause = { brandId };

        if (userType === 'super_admin' || userType === 'ens') {
            whereClause.userType = { [Op.notIn]: RESERVED_USER_TYPES };
        } else {
            const { restricted, allowedTypes } = await getEffectiveAllowedUserTypes(userId, 'Staff', 'canRead');
            whereClause.userType = restricted
                ? { [Op.in]: allowedTypes }
                : { [Op.notIn]: RESERVED_USER_TYPES };
        }

        if (userType !== 'super_admin') {
            if (!userId) {
                throw new Error('User id missing in request — check auth middleware');
            }
            whereClause.createdBy = userId;
        }

        if (search?.trim()) {
            whereClause[Op.or] = [
                { name: { [Op.iLike]: `%${search.trim()}%` } },
                { email: { [Op.iLike]: `%${search.trim()}%` } },
            ];
        }

        if (isActive !== undefined) whereClause.isActive = isActive === 'true';

        const { count, rows } = await User.findAndCountAll({
            where: whereClause,
            attributes: { exclude: ['password'] },
            include: [{
                model: Role,
                as: 'roles',
                through: { attributes: [] },
                attributes: ['id', 'name', 'type'],
                include: [{
                    model: Permission,
                    as: 'permissions',
                    include: [{ model: Module, as: 'module', attributes: ['id', 'name'], where: { isActive: true }, required: true }],
                }],
            }],
            order: [['createdAt', 'DESC']],
            limit,
            offset,
            distinct: true,
        });

        const allowedModuleIds = await _getUserAllowedModuleIds(userId);
        const filteredRows = rows.map(row => _filterPermissionsByAllowedModules(row, allowedModuleIds));

        return {
            totalRecords: count,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            limit,
            data: filteredRows,
        };
    }

    // ── GET STAFF BY ID ─────────────────────────────────────────────────
    static async getStaffById(id, req) {
        const { brandId, userId } = req.user;

        const staff = await User.findOne({
            where: { id, brandId, userType: { [Op.notIn]: RESERVED_USER_TYPES }, isActive: true },
            attributes: { exclude: ['password'] },
            include: [{
                model: Role,
                as: 'roles',
                through: { attributes: [] },
                attributes: ['id', 'name', 'type'],
                include: [{
                    model: Permission,
                    as: 'permissions',
                    include: [{ model: Module, as: 'module', attributes: ['id', 'name'], where: { isActive: true }, required: true }],
                }],
            }],
        });

        if (!staff) return staff;

        const allowedModuleIds = await _getUserAllowedModuleIds(userId);
        return _filterPermissionsByAllowedModules(staff, allowedModuleIds);
    }

    // ── UPDATE STAFF (super_admin and manager only) ──
    static async updateStaff(id, body, req) {
        const { name, email, phone, roleId, userType, isActive } = body;
        const { userId: actorId, brandId, userType: actorType } = req.user;

        // Only super_admin and manager can update staff
        if (actorType !== 'super_admin' && actorType !== 'manager' && actorType !== 'ens') {
            return { error: 'Only super_admin and manager can update staff', status: 403 };
        }

        const staff = await User.findOne({
            where: { id, brandId, userType: { [Op.notIn]: RESERVED_USER_TYPES } },
        });
        if (!staff) return { error: 'Staff not found or access denied', status: 404 };

        const updateData = { updatedBy: actorId };
        if (name !== undefined) updateData.name = name.trim();
        if (isActive !== undefined) updateData.isActive = isActive;

        if (email !== undefined) {
            const cleanEmail = email.trim().toLowerCase();
            // Check email uniqueness WITHIN THIS BRAND only
            const existing = await User.findOne({
                where: {
                    email: cleanEmail,
                    id: { [Op.ne]: id },
                    brandId: brandId  // ← Brand-scoped uniqueness
                }
            });
            if (existing) {
                return { error: 'Email already registered by another user in this brand', status: 409 };
            }
            updateData.email = cleanEmail;
        }

        if (userType !== undefined) {
            const cleanUserType = userType.trim().toLowerCase();
            const userTypeRecord = await UserType.findOne({ where: { name: cleanUserType, isActive: true } });
            if (!userTypeRecord) return { error: 'Invalid or inactive userType', status: 400 };

            if (actorType !== 'super_admin' && actorType !== 'ens') {
                const { restricted, allowedTypes } = await getEffectiveAllowedUserTypes(actorId, 'Staff', 'canUpdate');
                if (restricted && !allowedTypes.includes(cleanUserType)) {
                    return {
                        error: `You can only change userType to: ${allowedTypes.join(', ')}`,
                        status: 403,
                    };
                }
            }
            updateData.userType = cleanUserType;
        }
        if (phone !== undefined) {
            const cleanPhone = phone.trim();
            if (!cleanPhone) {
                return { error: 'Phone cannot be empty', status: 400 };
            }
            // Check phone uniqueness WITHIN THIS BRAND only
            const existingPhone = await User.findOne({
                where: {
                    phone: cleanPhone,
                    id: { [Op.ne]: id },
                    brandId: brandId  // ← Brand-scoped uniqueness
                }
            });
            if (existingPhone) {
                return { error: 'Phone number already registered by another user in this brand', status: 409 };
            }
            updateData.phone = cleanPhone;
        }

        const transaction = await User.sequelize.transaction();
        try {
            await User.update(updateData, { where: { id }, transaction });

            if (roleId !== undefined) {
                if (roleId) {
                    const role = await Role.findOne({
                        where: { id: roleId, brandId, isActive: true },
                        transaction
                    });
                    if (!role) {
                        await transaction.rollback();
                        return { error: 'Role not found or does not belong to your brand', status: 404 };
                    }

                    const cleanUserType = String(role.type || '').trim().toLowerCase();
                    if (!cleanUserType) {
                        await transaction.rollback();
                        return { error: 'Selected role has no linked user type', status: 400 };
                    }

                    // Check if actor has permission to change userType
                    if (actorType !== 'super_admin' && actorType !== 'ens') {
                        const { restricted, allowedTypes } = await getEffectiveAllowedUserTypes(actorId, 'Staff', 'canUpdate');
                        if (restricted && !allowedTypes.includes(cleanUserType)) {
                            await transaction.rollback();
                            return {
                                error: `You cannot update staff to this role/userType: ${allowedTypes.join(', ')}`,
                                status: 403,
                            };
                        }
                    }

                    // Remove existing role and assign new
                    await UserRole.destroy({ where: { userId: id }, transaction });
                    await UserRole.create({
                        userId: id,
                        roleId: Number(roleId),
                        assignedBy: actorId
                    }, { transaction });

                    // Update user's userType in users table
                    await User.update({ userType: cleanUserType }, { where: { id }, transaction });
                } else {
                    // If roleId is set to null, remove user role
                    await UserRole.destroy({ where: { userId: id }, transaction });
                }
            }

            await transaction.commit();
            await _invalidateUserPermissionsCache(id);
        } catch (error) {
            await transaction.rollback();
            throw error;
        }

        const updated = await User.findOne({
            where: { id },
            attributes: { exclude: ['password'] },
            include: [{
                model: Role,
                as: 'roles',
                through: { attributes: [] },
                attributes: ['id', 'name', 'type']
            }]
        });
        return { data: updated };
    }

    // ── DELETE STAFF (super_admin and manager only) ──
    static async deleteStaff(id, req) {
        const { brandId, userType: actorType } = req.user;

        // Only super_admin and manager can delete staff
        if (actorType !== 'super_admin' && actorType !== 'manager' && actorType !== 'ens') {
            return { error: 'Only super_admin and manager can delete staff', status: 403 };
        }

        const staff = await User.findOne({
            where: { id, brandId, userType: { [Op.notIn]: RESERVED_USER_TYPES } },
        });
        if (!staff) return { error: 'Staff not found or access denied', status: 404 };

        const transaction = await User.sequelize.transaction();
        try {
            // 1. Delete role mappings
            await UserRole.destroy({ where: { userId: id }, transaction });

            // 2. Delete store assignments
            await StoreUser.destroy({ where: { userId: id }, transaction });

            // 3. Delete user record
            await User.destroy({ where: { id }, transaction });

            await transaction.commit();
            await _invalidateUserPermissionsCache(id);
            return { data: null };
        } catch (error) {
            await transaction.rollback();
            throw error;
        }
    }

    // ── ASSIGN ROLE TO STAFF ────────────────────────────────────────────
    static async assignRole(targetStaffId, roleId, req) {
        const { userId: actorId, brandId } = req.user;

        const staff = await User.findOne({
            where: { id: targetStaffId, brandId, userType: { [Op.notIn]: RESERVED_USER_TYPES } },
        });
        if (!staff) return { error: 'Staff not found or access denied', status: 404 };

        const valid = await _validateRoleBelongsToBrand(roleId, brandId);
        if (!valid) return { error: 'Role not found or does not belong to your brand', status: 404 };

        const [userRole, created] = await UserRole.findOrCreate({
            where: { userId: targetStaffId, roleId },
            defaults: { userId: targetStaffId, roleId, assignedBy: actorId },
        });

        await _invalidateUserPermissionsCache(targetStaffId);
        return { data: userRole, created };
    }

    // ── REVOKE ROLE FROM STAFF ──────────────────────────────────────────
    static async revokeRole(targetStaffId, roleId, req) {
        const { brandId } = req.user;

        const staff = await User.findOne({
            where: { id: targetStaffId, brandId, userType: { [Op.notIn]: RESERVED_USER_TYPES } },
        });
        if (!staff) return { error: 'Staff not found or access denied', status: 404 };

        const deleted = await UserRole.destroy({
            where: { userId: targetStaffId, roleId },
        });
        if (!deleted) return { error: 'Role assignment not found', status: 404 };

        await _invalidateUserPermissionsCache(targetStaffId);
        return { data: null };
    }

    // ── GET AVAILABLE MODULES ───────────────────────────────────────────
    static async getAvailableModules(req) {
        const { userId } = req.user;
        if (!userId) return [];

        const allowedIds = await _getUserAllowedModuleIds(userId);
        if (!allowedIds.size) return [];

        return await Module.findAll({
            where: { id: [...allowedIds], isActive: true },
            order: [['name', 'ASC']],
        });
    }

    // ── GET AVAILABLE USER TYPES (staff-create dropdown ke liye — NAYA) ──
    static async getAvailableUserTypes(req) {
        const { userId, userType } = req.user;

        if (userType === 'super_admin' || userType === 'ens') {
            return await UserType.findAll({
                where: { name: { [Op.notIn]: RESERVED_USER_TYPES }, isActive: true },
                order: [['hierarchy', 'ASC']],
            });
        }

        const { restricted, allowedTypes } = await getEffectiveAllowedUserTypes(userId, 'Staff', 'canWrite');
        if (!restricted) {
            return await UserType.findAll({
                where: { name: { [Op.notIn]: RESERVED_USER_TYPES }, isActive: true },
                order: [['hierarchy', 'ASC']],
            });
        }

        if (!allowedTypes.length) return [];
        return await UserType.findAll({
            where: { name: allowedTypes, isActive: true },
            order: [['hierarchy', 'ASC']],
        });
    }
}