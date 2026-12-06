import { Op } from 'sequelize';
import {
    Role, Permission, UserRole, User, Module,
} from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { superAdminRoleGuard } from '../../../../shared/helpers/superAdminRole.js';

const CACHE_TTL = 300;

export class RolesService {

    // ─────────────────────────────────────────────────────────────────────────
    // PRIVATE HELPER
    // Kisi bhi user ke UserRole → Role → Permission se allowed moduleIds nikalo.
    // Superadmin ke liye: apna userId pass karo → apne assigned roles ki permissions
    // Admin ke liye:      parentId pass karo  → parent superadmin ki permissions
    // ─────────────────────────────────────────────────────────────────────────
    static async _getAllowedModuleIds(userId) {
        const userRoles = await UserRole.findAll({
            where: { userId },
            include: [{
                model: Role,
                as: 'role',
                include: [{ model: Permission, as: 'permissions', attributes: ['moduleId'] }],
            }],
        });

        const moduleIds = new Set();
        userRoles.forEach(ur => {
            ur.role?.permissions?.forEach(p => moduleIds.add(p.moduleId));
        });
        return moduleIds;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CACHE INVALIDATION HELPERS
    // ─────────────────────────────────────────────────────────────────────────
    static async _invalidateRolesListCache(userId) {
        const redisClient = await getRedisClient();
        const keys = await redisClient.keys(`roles:all:${userId}:*`);
        if (keys.length) await redisClient.del(keys);
    }

    static async _invalidateRoleCache(roleId) {
        const redisClient = await getRedisClient();
        const rk = await redisClient.keys(`roles:${roleId}:*`);
        if (rk.length) await redisClient.del(rk);
        const pk = await redisClient.keys(`roles:permissions:${roleId}:*`);
        if (pk.length) await redisClient.del(pk);
        // us role se jude users ki permission cache bhi hatao
        const userRoles = await UserRole.findAll({ where: { roleId } });
        for (const ur of userRoles) {
            await redisClient.del(`permissions:${ur.userId}`);
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // GET ALL ROLES
    // super_admin → apne userId (brandId) ke roles
    // admin       → apne userId (brandId) ke roles
    // ─────────────────────────────────────────────────────────────────────────
    static async getAllRoles(req) {
        let { page = 1, limit = 10, search, isActive } = req.query;
        page = Number(page);
        limit = Number(limit);
        if (search?.trim()) page = 1;
        const offset = (page - 1) * limit;
        const { userType, userId } = req.user;

        const cacheKey = `roles:all:${userId}:${page}:${limit}:${search?.trim() || ''}:${isActive ?? ''}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const whereClause = {};
        if (userType === 'super_admin' || userType === 'admin') whereClause.brandId = userId;
        if (search?.trim()) whereClause.name = { [Op.iLike]: `%${search.trim()}%` };
        if (isActive !== undefined) whereClause.isActive = isActive === 'true';

        const { count, rows } = await Role.findAndCountAll({
            where: whereClause,
            include: [
                {
                    model: Permission, as: 'permissions',
                    include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
                },
                {
                    model: User, as: 'creator',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                    required: false,
                },
            ],
            order: [['createdAt', 'DESC']],
            limit, offset,
            distinct: true,
        });

        const formattedRows = rows.map(row => {
            const rowJson = row.toJSON();
            rowJson.createdBy = rowJson.creator || null;
            delete rowJson.creator;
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

    // ─────────────────────────────────────────────────────────────────────────
    // GET ROLE BY ID
    // ─────────────────────────────────────────────────────────────────────────
    static async getRoleById(id, req) {
        const { userType, userId } = req.user;

        const cacheKey = `roles:${id}:${userId}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const whereClause = { id };
        if (userType === 'super_admin' || userType === 'admin') whereClause.brandId = userId;

        const role = await Role.findOne({
            where: whereClause,
            include: [
                {
                    model: Permission, as: 'permissions',
                    include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
                },
                {
                    model: User, as: 'creator',
                    attributes: ['id', 'name', 'email', 'phone', 'userType'],
                    required: false,
                },
            ],
        });

        if (!role) return null;

        const roleJson = role.toJSON();
        roleJson.createdBy = roleJson.creator || null;
        delete roleJson.creator;

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(roleJson));
        return roleJson;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CREATE ROLE
    // super_admin → koi bhi valid type (admin, staff) — 'super_admin' bhi bana sakta hai
    // admin       → sirf 'staff' type bana sakta hai
    // ─────────────────────────────────────────────────────────────────────────
    static async createRole({ name, description, type }, req) {
        const { userType, userId } = req.user;
        const brandId = userId;

        const validTypes = ['super_admin', 'admin', 'staff'];
        if (!validTypes.includes(type)) {
            return { error: 'Invalid role type. Allowed: super_admin, admin, staff', status: 400 };
        }

        // Admin restriction
        if (userType === 'admin' && type === 'super_admin') {
            return { error: 'Admin cannot create a super_admin type role', status: 403 };
        }

        const superAdminError = superAdminRoleGuard(req.user, name);
        if (superAdminError) return superAdminError;

        const existing = await Role.findOne({ where: { name: name.trim(), brandId } });
        if (existing) return { error: 'Role already exists for this brand', status: 409 };

        const role = await Role.create({ name: name.trim(), description, type, brandId, createdBy: userId });
        await RolesService._invalidateRolesListCache(userId);
        return { data: role };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // UPDATE ROLE
    // ─────────────────────────────────────────────────────────────────────────
    static async updateRole(id, { name, description, isActive }, req) {
        const { userType, userId } = req.user;

        const whereClause = { id };
        if (userType === 'super_admin' || userType === 'admin') whereClause.brandId = userId;

        const role = await Role.findOne({ where: whereClause });
        if (!role) return { error: 'Role not found or access denied', status: 404 };

        const superAdminError = superAdminRoleGuard(req.user, name, role.name);
        if (superAdminError) return superAdminError;

        if (name) {
            const dup = await Role.findOne({ where: { name: name.trim(), brandId: role.brandId, id: { [Op.ne]: id } } });
            if (dup) return { error: 'Role name already exists', status: 409 };
        }

        await Role.update(
            {
                ...(name && { name: name.trim() }),
                ...(description !== undefined && { description }),
                ...(isActive !== undefined && { isActive }),
            },
            { where: { id } }
        );

        await RolesService._invalidateRoleCache(id);
        await RolesService._invalidateRolesListCache(userId);
        return { data: await Role.findOne({ where: { id } }) };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // DELETE ROLE
    // ─────────────────────────────────────────────────────────────────────────
    static async deleteRole(id, req) {
        const { userType, userId } = req.user;

        const whereClause = { id };
        if (userType === 'super_admin' || userType === 'admin') whereClause.brandId = userId;

        const role = await Role.findOne({ where: whereClause });
        if (!role) return { error: 'Role not found or access denied', status: 404 };

        // Check if role is currently assigned to any users
        const assignedUserRoles = await UserRole.findAll({
            where: { roleId: id },
            attributes: ['userId'],
        });

        if (assignedUserRoles.length > 0) {
            const userIds = [...new Set(assignedUserRoles.map(ur => ur.userId))];
            const users = await User.findAll({
                where: { id: { [Op.in]: userIds } },
                attributes: ['id', 'name', 'email'],
            });
            const userNames = users.map(u => u.name || u.email).filter(Boolean);
            const userListStr = userNames.length > 0
                ? (userNames.length <= 3 ? userNames.join(', ') : `${userNames.slice(0, 3).join(', ')} and ${userNames.length - 3} others`)
                : `${userIds.length} user(s)`;

            return {
                error: `Cannot delete role '${role.name || role.type}' because it is currently assigned to ${userListStr}. Please unassign the role from all users first.`,
                status: 400
            };
        }

        await Role.destroy({ where: { id } });
        await RolesService._invalidateRoleCache(id);
        await RolesService._invalidateRolesListCache(userId);
        return { data: null };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // GET ROLE PERMISSIONS
    // ─────────────────────────────────────────────────────────────────────────
    static async getRolePermissions(roleId, req) {
        const { userType, userId } = req.user;

        const cacheKey = `roles:permissions:${roleId}:${userId}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        console.log(`Cache [${cacheKey}]:`, cached ? '✅ HIT' : '❌ MISS');
        if (cached) return JSON.parse(cached);

        const whereRole = { id: roleId };
        if (userType === 'super_admin' || userType === 'admin') whereRole.brandId = userId;

        const role = await Role.findOne({
            where: whereRole,
            include: [{
                model: Permission, as: 'permissions',
                include: [{ model: Module, as: 'module', attributes: ['id', 'name', 'description'] }],
            }],
        });
        if (!role) return null;

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(role.permissions));
        return role.permissions;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // UPSERT PERMISSIONS
    //
    // super_admin → sirf wohi moduleIds assign kar sakta hai jo
    //               uske apne UserRole → Permission mein hain (login response wale)
    // admin       → sirf wohi moduleIds assign kar sakta hai jo
    //               uske parent (superadmin) ke UserRole → Permission mein hain
    // ─────────────────────────────────────────────────────────────────────────
    static async upsertPermissions(permissionsArray, req) {
        const { userType, userId, parentId } = req.user;

        if (!Array.isArray(permissionsArray)) permissionsArray = [permissionsArray];

        const roleIds = [...new Set(permissionsArray.map(p => p.roleId))];
        const moduleIds = [...new Set(permissionsArray.map(p => p.moduleId))];

        // Role ownership check — role usi user ki brand ka hona chahiye
        const whereRole = { id: roleIds };
        if (userType === 'super_admin' || userType === 'admin') whereRole.brandId = userId;
        const roles = await Role.findAll({ where: whereRole });
        const validRoleIds = new Set(roles.map(r => r.id));

        const invalidRole = permissionsArray.find(p => !validRoleIds.has(p.roleId));
        if (invalidRole) return { error: `Role not found or access denied: ${invalidRole.roleId}`, status: 404 };

        // Module active check
        const modules = await Module.findAll({ where: { id: moduleIds, isActive: true } });
        const validModuleIds = new Set(modules.map(m => m.id));
        const invalidModule = permissionsArray.find(p => !validModuleIds.has(p.moduleId));
        if (invalidModule) return { error: `Module not found or inactive: ${invalidModule.moduleId}`, status: 404 };

        // ── Allowed modules restriction ─────────────────────────────────────────
        // superadmin: apne khud ke UserRole → Permission se allowed modules
        // admin:      apne parentId ke UserRole → Permission se allowed modules
        const checkUserId = userType === 'super_admin' ? userId : parentId;
        if (!checkUserId) return { error: 'Cannot determine allowed modules', status: 403 };

        const allowedModuleIds = await RolesService._getAllowedModuleIds(checkUserId);

        const restricted = permissionsArray.find(p => !allowedModuleIds.has(p.moduleId));
        if (restricted) {
            return {
                error: `Module ${restricted.moduleId} is not in your allowed modules list.`,
                status: 403,
            };
        }
        // ───────────────────────────────────────────────────────────────────────

        const results = await Promise.all(
            permissionsArray.map(async ({ roleId, moduleId, canRead, canWrite, canUpdate, canDelete }) => {
                const [perm, created] = await Permission.findOrCreate({
                    where: { roleId, moduleId },
                    defaults: {
                        roleId, moduleId,
                        canRead: canRead ?? false,
                        canWrite: canWrite ?? false,
                        canUpdate: canUpdate ?? false,
                        canDelete: canDelete ?? false,
                    },
                });

                if (!created) {
                    const updates = {};
                    if (canRead !== undefined) updates.canRead = canRead;
                    if (canWrite !== undefined) updates.canWrite = canWrite;
                    if (canUpdate !== undefined) updates.canUpdate = canUpdate;
                    if (canDelete !== undefined) updates.canDelete = canDelete;
                    await Permission.update(updates, { where: { roleId, moduleId } });
                    return { data: await Permission.findOne({ where: { roleId, moduleId } }), created: false };
                }

                return { data: perm, created: true };
            })
        );

        await Promise.all([
            ...roleIds.map(id => RolesService._invalidateRoleCache(id)),
            RolesService._invalidateRolesListCache(userId),
        ]);

        return { data: results };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // REMOVE PERMISSION
    // ─────────────────────────────────────────────────────────────────────────
    static async removePermission({ roleId, moduleId }, req) {
        const { userType, userId } = req.user;

        const whereRole = { id: roleId };
        if (userType === 'super_admin' || userType === 'admin') whereRole.brandId = userId;

        const role = await Role.findOne({ where: whereRole });
        if (!role) return { error: 'Role not found or access denied', status: 404 };

        const deleted = await Permission.destroy({ where: { roleId, moduleId } });
        if (!deleted) return { error: 'Permission not found', status: 404 };

        await RolesService._invalidateRoleCache(roleId);
        await RolesService._invalidateRolesListCache(userId);
        return { data: null };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // GET AVAILABLE MODULES
    // Frontend ke liye — permission assign karte waqt dropdown mein
    // sirf allowed modules dikhao
    // ─────────────────────────────────────────────────────────────────────────
    static async getAvailableModules(req) {
        const { userType, userId, parentId } = req.user;

        const checkUserId = userType === 'super_admin' ? userId : parentId;
        if (!checkUserId) return [];

        const allowedIds = await RolesService._getAllowedModuleIds(checkUserId);
        if (!allowedIds.size) return [];

        return await Module.findAll({
            where: { id: [...allowedIds], isActive: true },
            order: [['name', 'ASC']],
        });
    }
}