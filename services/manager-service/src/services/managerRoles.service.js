import { Op } from 'sequelize';
import { Role, Permission, UserRole, Module, UserType, User } from '../../../../shared/models/index.js';
import { getEffectiveAllowedUserTypes } from '../../../../shared/utils/userTypeGuards.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { superAdminRoleGuard } from '../../../../shared/helpers/superAdminRole.js';

const CACHE_TTL = 60;

async function _invalidateRolesListCache(brandId) {
    const redisClient = await getRedisClient();
    const keys = await redisClient.keys(`mgr:roles:all:${brandId}:*`);
    if (keys.length) await redisClient.del(keys);
}

async function _invalidateRoleCache(roleId) {
    const redisClient = await getRedisClient();
    const rk = await redisClient.keys(`mgr:roles:${roleId}:*`);
    if (rk.length) await redisClient.del(rk);
    const pk = await redisClient.keys(`mgr:roles:permissions:${roleId}:*`);
    if (pk.length) await redisClient.del(pk);
    const userRoles = await UserRole.findAll({ where: { roleId } });
    const redisClient2 = await getRedisClient();
    for (const ur of userRoles) {
        await redisClient2.del(`permissions:${ur.userId}`);
    }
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
    if (!data || !data.permissions) return data;

    const copy = JSON.parse(JSON.stringify(data));
    copy.permissions = copy.permissions.filter(perm =>
        allowedModuleIds.has(perm.moduleId)
    );
    return copy;
}

// ── Actor ke apne per-module R/W/U/D flags (OR-combined across roles) ──
// Sirf "kaunsa module allowed hai" (Set) kaafi nahi tha — permission
// assign karte waqt ye bhi janna zaroori hai ki actor ke paas KHUD kaunsi
// flags (read/write/update/delete) hai, taaki wo kisi doosre role ko
// apne se zyada permission na de sake (privilege escalation).
async function _getUserModuleFlags(userId) {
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

    const flagsByModule = new Map();
    userRoles.forEach(ur => {
        ur.role?.permissions?.forEach(p => {
            const existing = flagsByModule.get(p.moduleId) || {
                canRead: false, canWrite: false, canUpdate: false, canDelete: false,
            };
            flagsByModule.set(p.moduleId, {
                canRead: existing.canRead || !!p.canRead,
                canWrite: existing.canWrite || !!p.canWrite,
                canUpdate: existing.canUpdate || !!p.canUpdate,
                canDelete: existing.canDelete || !!p.canDelete,
            });
        });
    });
    return flagsByModule;
}

export class ManagerRolesService {

    // ── GET ALL ROLES ──────────────────────────────────────────────────
    static async getAllRoles(req) {
        let { page = 1, limit = 10, search, isActive } = req.query;
        page = Number(page);
        limit = Number(limit);
        if (search?.trim()) page = 1;
        const offset = (page - 1) * limit;
        const { brandId, userId, userType } = req.user;

        // ── Non-super-admin ko sirf APNE bnaye hue roles dikhein ────────
        // Pehle sirf brandId se filter hota tha — matlab ek "store
        // manager" ko super_admin ke bnaye hue "Floor Manager"/"store
        // manager" (khud uska apna) role bhi "All Roles" list me dikh
        // jaate the. Ab non-super-admin/ens actors sirf wahi roles
        // dekhenge jo UNHONE khud create kiye hain (createdBy = khud) —
        // super_admin/ens ke liye pehle jaisa hi poora brand-wide list.
        const isScoped = userType !== 'super_admin' && userType !== 'ens';

        // ⚠️ cache key me scope-identifier (userId jab restricted ho)
        // add kiya — warna ek user ka filtered result cache se kisi
        // doosre user (ya super_admin) ko galti se serve ho jaata.
        const scopeKey = isScoped ? `u${userId}` : 'all';
        const cacheKey = `mgr:roles:all:${brandId}:${scopeKey}:${page}:${limit}:${search?.trim() || ''}:${isActive ?? ''}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        if (cached) return JSON.parse(cached);

        const whereClause = { brandId };
        if (isScoped) whereClause.createdBy = userId;
        if (search?.trim()) whereClause.name = { [Op.iLike]: `%${search.trim()}%` };
        if (isActive !== undefined) whereClause.isActive = isActive === 'true';

        const { count, rows } = await Role.findAndCountAll({
            where: whereClause,
            include: [
                {
                    model: Permission, as: 'permissions',
                    where: { [Op.or]: [{ brandId: null }, { brandId }] },
                    include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
                    required: false,
                },
                // ✅ readable label seedha yahin se aata hai — refresh ka wait nahi
                { model: UserType, as: 'userTypeInfo', attributes: ['name', 'label'] },
            ],
            order: [['createdAt', 'DESC']],
            limit,
            offset,
            distinct: true,
        });

        // ✅ FIX: Merge global + brand-specific permissions (brand-specific overrides global)
        const mergedRows = rows.map(row => {
            const rowJson = row.toJSON();
            if (!rowJson.permissions || rowJson.permissions.length === 0) {
                return rowJson;
            }

            const merged = {};
            rowJson.permissions
                .filter(p => p.brandId === null)
                .forEach(p => {
                    merged[p.moduleId] = p;
                });
            rowJson.permissions
                .filter(p => p.brandId === brandId)
                .forEach(p => {
                    merged[p.moduleId] = p;
                });

            return { ...rowJson, permissions: Object.values(merged) };
        });

        const allowedModuleIds = await _getUserAllowedModuleIds(userId);
        const filteredRows = mergedRows.map(row => _filterPermissionsByAllowedModules(row, allowedModuleIds));

        const result = {
            totalRecords: count,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            limit,
            data: filteredRows,
        };

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
        return result;
    }

    // ── GET ROLE BY ID ─────────────────────────────────────────────────
    static async getRoleById(id, req) {
        const { brandId, userId } = req.user;

        const cacheKey = `mgr:roles:${id}:${brandId}:${userId}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        if (cached) return JSON.parse(cached);

        const role = await Role.findOne({
            where: { id, brandId, isActive: true },
            include: [
                {
                    model: Permission, as: 'permissions',
                    where: { [Op.or]: [{ brandId: null }, { brandId }] },
                    include: [{ model: Module, as: 'module', attributes: ['id', 'name'], where: { isActive: true }, required: true }],
                    required: false,
                },
                { model: UserType, as: 'userTypeInfo', attributes: ['name', 'label'] },
            ],
        });

        if (!role) return role;

        // ✅ FIX: Merge global + brand-specific permissions (brand-specific overrides global)
        const roleJson = role.toJSON();
        if (roleJson.permissions && roleJson.permissions.length > 0) {
            const merged = {};
            roleJson.permissions
                .filter(p => p.brandId === null)
                .forEach(p => {
                    merged[p.moduleId] = p;
                });
            roleJson.permissions
                .filter(p => p.brandId === brandId)
                .forEach(p => {
                    merged[p.moduleId] = p;
                });
            roleJson.permissions = Object.values(merged);
        }

        const allowedModuleIds = await _getUserAllowedModuleIds(userId);
        const filteredRole = _filterPermissionsByAllowedModules(roleJson, allowedModuleIds);
        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(filteredRole));
        return filteredRole;
    }

    // ── CREATE ROLE (super_admin and manager only) ────────────────────────────
    static async createRole({ name, description, type, typeLabel }, req) {
        const { userId: actorId, brandId, userType: actorType } = req.user;

        // Only super_admin and manager can create roles
        if (actorType !== 'super_admin') {
            return { error: 'Only super_admin can create roles', status: 403 };
        }

        const superAdminError = superAdminRoleGuard(req.user, name);
        if (superAdminError) return superAdminError;

        // ── UserType ab BILKUL ALAG SE manage nahi karna padta ──────────
        // Pehle 2 iteration hue the:
        //  1) Pehle: Role banane se PEHLE UserType alag "Manage User
        //     Types" screen se banana padta tha, warna "Invalid role
        //     type" error aata tha.
        //  2) Fir: Role-create form me hi ek "type" input/dropdown tha
        //     (existing select ya naya type type karo) — abhi bhi ek
        //     ALAG field manage karna pad raha tha.
        //
        // ✅ AB (final): `type` bilkul optional hai. Agar frontend se
        // nahi bheja gaya, to ROLE NAME se hi khud-ba-khud (auto-slugify)
        // bana liya jata hai — UI par koi "type" field/list dikhane ki
        // zaroorat hi nahi. Har role apna khud ka user-type ban jata hai,
        // fully automatic, bina kisi extra input ke.
        //
        // (Agar koi caller explicitly `type` bhejna chahe — jaise
        // multiple roles ko ek hi shared type ke under group karna ho —
        // wo abhi bhi kaam karega, backward-compatible.)
        const rawType = (type && String(type).trim()) || name;
        const cleanType = String(rawType).trim().toLowerCase().replace(/\s+/g, '_');
        if (!cleanType) return { error: 'Invalid role name/type', status: 400 };

        const displayLabel =
            (typeLabel && typeLabel.trim()) ||
            (type && String(type).trim()) ||
            name.trim();

        // ⭐ FIX — this lookup/create was GLOBAL (no brandId), so Brand A
        // creating a "Floor Manager" role would silently reuse (or get
        // blocked by) Brand B's "floor_manager" UserType record — same
        // class of bug as UserTypeService.create(). Now scoped per brand,
        // exactly like the standalone UserType CRUD.
        let userTypeRecord = await UserType.findOne({ where: { name: cleanType, brandId } });
        if (userTypeRecord && !userTypeRecord.isActive) {
            return { error: 'This role type is deactivated. Please activate it first.', status: 400 };
        }
        if (!userTypeRecord) {
            userTypeRecord = await UserType.create({
                name: cleanType,
                label: displayLabel,
                isSystem: false,
                brandId,
                createdBy: actorId || null,
                updatedBy: actorId || null,
            });
        }

        const existing = await Role.findOne({ where: { name: name.trim(), brandId } });
        if (existing) return { error: 'Role already exists for this brand', status: 409 };

        const role = await Role.create({
            name: name.trim(),
            description,
            type: cleanType,  // ✅ normalized — UserType.name se hamesha exactly match karega
            brandId,
            createdBy: actorId,
        });

        await _invalidateRolesListCache(brandId);

        // ✅ userTypeRecord upar hi resolve/create ho chuka hai — seedha
        // attach kar do, taaki role create hote hi (bina refresh/refetch
        // ke) response me readable label mil jaye
        return {
            data: {
                ...role.toJSON(),
                userTypeInfo: { name: userTypeRecord.name, label: userTypeRecord.label },
            },
        };
    }

    // ── UPDATE ROLE (super_admin and manager only) ────────────────────────────
    static async updateRole(id, { name, description, isActive }, req) {
        const { brandId, userType: actorType } = req.user;

        // Only super_admin and manager can update roles
        if (actorType !== 'super_admin') {
            return { error: 'Only super_admin can update roles', status: 403 };
        }

        const role = await Role.findOne({ where: { id, brandId } });
        if (!role) return { error: 'Role not found or access denied', status: 404 };

        const superAdminError = superAdminRoleGuard(req.user, name, role.name);
        if (superAdminError) return superAdminError;

        if (name) {
            const dup = await Role.findOne({
                where: { name: name.trim(), brandId, id: { [Op.ne]: id } },
            });
            if (dup) return { error: 'Role name already exists', status: 409 };
        }

        const trimmedName = name?.trim();
        const nameChanged = !!trimmedName && trimmedName !== role.name;

        await Role.update(
            {
                ...(name && { name: trimmedName }),
                ...(description !== undefined && { description }),
                ...(isActive !== undefined && { isActive }),
            },
            { where: { id } }
        );

        // ── Role Name badla to uska UserType label bhi turant sync ─────
        // Role create ke time UserType.label = Role Name hi set hota hai.
        // Agar sirf role.name update kiya jaye aur UserType.label ko
        // chhod diya jaye, to badge/dropdown me purana naam hi dikhta
        // reh jata — isliye ab dono ek sath update hote hai.
        //
        // Safety: sirf tab sync karte hai jab ye type "akele" isi role
        // ka ho — koi aur role (shared-type case) ya system type
        // (ens/super_admin) ho to uska label kisi ek role ke rename se
        // nahi badalna chahiye.
        if (nameChanged && role.type) {
            // ⭐ FIX — brand-scoped. Without this, since role/user-type names
            // are no longer globally unique across brands, renaming a role
            // in ONE brand could rename the UserType, other roles' `type`,
            // and even other brands' USERS' userType column wherever the
            // same type name happened to exist — silent cross-brand data
            // corruption. Every lookup/update below is now scoped to this
            // brand only.
            const userTypeRecord = await UserType.findOne({ where: { name: role.type, brandId } });
            if (userTypeRecord && !userTypeRecord.isSystem) {
                const otherRolesUsingType = await Role.count({
                    where: { type: role.type, brandId, id: { [Op.ne]: id } },
                });
                if (!otherRolesUsingType) {
                    const newSlug = trimmedName.toLowerCase().replace(/\s+/g, '_');
                    const oldSlug = role.type;

                    const transaction = await Role.sequelize.transaction();
                    try {
                        // 1. Update the UserType record name and label
                        await UserType.update(
                            { name: newSlug, label: trimmedName, updatedBy: req.user.userId || null },
                            { where: { id: userTypeRecord.id }, transaction }
                        );

                        // 2. Update the Role's type column — scoped to this brand
                        await Role.update(
                            { type: newSlug },
                            { where: { type: oldSlug, brandId }, transaction }
                        );

                        // Fetch affected users to clear cache — scoped to this brand
                        const affectedUsers = await User.findAll({
                            where: { userType: oldSlug, brandId },
                            attributes: ['id'],
                            transaction
                        });

                        // 3. Update the User's userType column — scoped to this brand
                        await User.update(
                            { userType: newSlug },
                            { where: { userType: oldSlug, brandId }, transaction }
                        );

                        await transaction.commit();

                        // Invalidate cache
                        const redisClient = await getRedisClient();
                        for (const u of affectedUsers) {
                            await redisClient.del(`permissions:${u.id}`);
                        }
                    } catch (error) {
                        await transaction.rollback();
                        throw error;
                    }
                }
            }
        }

        await _invalidateRoleCache(id);
        await _invalidateRolesListCache(brandId);
        return {
            data: await Role.findOne({
                where: { id },
                include: [{ model: UserType, as: 'userTypeInfo', attributes: ['name', 'label'] }],
            }),
        };
    }

    // ── DELETE ROLE (super_admin and manager only) ────────────────────────────
    static async deleteRole(id, req) {
        const { brandId, userType: actorType } = req.user;

        // Only super_admin and manager can delete roles
        if (actorType !== 'super_admin') {
            return { error: 'Only super_admin can delete roles', status: 403 };
        }

        const role = await Role.findOne({ where: { id, brandId } });
        if (!role) return { error: 'Role not found', status: 404 };

        const roleType = role.type; // e.g. 'floor_manager'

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

        const transaction = await Role.sequelize.transaction();
        try {
            // 1. Is role ki apni permissions delete karo
            await Permission.destroy({ where: { roleId: id }, transaction });

            // 2. Is role assigned staff se bhi hata do
            await UserRole.destroy({ where: { roleId: id }, transaction });

            // 3. ⭐ Dusre roles ke "allowedTypes"/"CAN ADD" list se is roleType ko remove karo
            const otherRoles = await Role.findAll({
                where: { brandId, id: { [Op.ne]: id } },
                transaction
            });

            for (const r of otherRoles) {
                if (Array.isArray(r.allowedTypes) && r.allowedTypes.includes(roleType)) {
                    const updatedAllowedTypes = r.allowedTypes.filter(t => t !== roleType);
                    await r.update({ allowedTypes: updatedAllowedTypes }, { transaction });
                }
            }

            // 4. Role delete karo
            await Role.destroy({ where: { id }, transaction });

            await transaction.commit();

            // ⭐ FIX — deleteRole was the one mutation that never invalidated
            // Redis. createRole/updateRole/upsertPermissions all call these
            // same helpers already; delete had simply been missed, so the
            // cached list (mgr:roles:all:*) kept serving the deleted role
            // until its 300s TTL expired — showing "Role not found" on a
            // role the UI still displayed.
            await _invalidateRoleCache(id);
            await _invalidateRolesListCache(brandId);

            return { data: null };
        } catch (error) {
            await transaction.rollback();
            throw error;
        }
    }

    // ── GET ROLE PERMISSIONS ───────────────────────────────────────────
    static async getRolePermissions(roleId, req) {
        const { brandId } = req.user;

        const cacheKey = `mgr:roles:permissions:${roleId}:${brandId}`;
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey);
        if (cached) return JSON.parse(cached);

        const role = await Role.findOne({
            where: { id: roleId, brandId },
            include: [{
                model: Permission, as: 'permissions',
                include: [{ model: Module, as: 'module', attributes: ['id', 'name', 'description'] }],
            }],
        });
        if (!role) return null;

        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(role.permissions));
        return role.permissions;
    }

    // ── UPSERT PERMISSIONS (allowedUserTypes support ke saath) ─────────
    static async upsertPermissions(permissionsArray, req) {
        const { userId: actorId, brandId, userType: actorType } = req.user;

        if (!Array.isArray(permissionsArray)) permissionsArray = [permissionsArray];

        const roleIds = [...new Set(permissionsArray.map(p => p.roleId))];
        const moduleIds = [...new Set(permissionsArray.map(p => p.moduleId))];

        // Role ownership check — role isi BRAND ka hona chahiye
        const roles = await Role.findAll({ where: { id: roleIds, brandId } });
        const validRoleIds = new Set(roles.map(r => r.id));
        const invalidRole = permissionsArray.find(p => !validRoleIds.has(p.roleId));
        if (invalidRole) return { error: `Role not found or access denied: ${invalidRole.roleId}`, status: 404 };

        // Module active check
        const modules = await Module.findAll({ where: { id: moduleIds, isActive: true } });
        const validModuleIds = new Set(modules.map(m => m.id));
        const invalidModule = permissionsArray.find(p => !validModuleIds.has(p.moduleId));
        if (invalidModule) return { error: `Module not found or inactive: ${invalidModule.moduleId}`, status: 404 };

        // Actor apne khud ke ACTUALLY-ON allowed modules check
        const allowedModuleIds = await _getUserAllowedModuleIds(actorId);
        const restricted = permissionsArray.find(p => !allowedModuleIds.has(p.moduleId));
        if (restricted) {
            return {
                error: `Module ${restricted.moduleId} is not allowed. You can only assign modules that are allowed for your role.`,
                status: 403,
            };
        }

        // ✅ NAYA — PRIVILEGE ESCALATION ROKO: actor sirf wahi flags
        // (read/write/update/delete) kisi doosre role ko de sakta hai
        // jo uske khud ke paas hai. Jaise agar actor ke paas sirf
        // canRead hai to wo kisi ko canWrite=true nahi de sakta —
        // sirf module-level access check kaafi nahi tha.
        // (super_admin/ens is check se bahar hai — unke paas hamesha
        // full access hota hai.)
        if (actorType !== 'super_admin' && actorType !== 'ens') {
            const actorFlags = await _getUserModuleFlags(actorId);
            const FLAG_KEYS = ['canRead', 'canWrite', 'canUpdate', 'canDelete'];
            for (const p of permissionsArray) {
                const mine = actorFlags.get(p.moduleId) || {
                    canRead: false, canWrite: false, canUpdate: false, canDelete: false,
                };
                const overReach = FLAG_KEYS.find((key) => p[key] === true && !mine[key]);
                if (overReach) {
                    const moduleName = modules.find(m => m.id === p.moduleId)?.name || p.moduleId;
                    return {
                        error: `You do not have '${overReach.replace('can', '')}' permission on module '${moduleName}', so you cannot grant it to another role.`,
                        status: 403,
                    };
                }
            }
        }

        // ✅ NAYA — allowedUserTypes bhejne wali entries validate karo
        const moduleIdToName = new Map(modules.map(m => [m.id, m.name]));
        const entriesWithTypes = permissionsArray.filter(p => Array.isArray(p.allowedUserTypes));

        if (entriesWithTypes.length) {
            const allTypeNames = [
                ...new Set(entriesWithTypes.flatMap(p => p.allowedUserTypes)
                    .map(t => String(t).trim().toLowerCase())
                    .filter(Boolean)),
            ];
            if (allTypeNames.length) {
                const validTypes = await UserType.findAll({ where: { name: allTypeNames, isActive: true } });
                const validTypeNames = new Set(validTypes.map(t => t.name));
                const invalidType = allTypeNames.find(t => !validTypeNames.has(t));
                if (invalidType) return { error: `Invalid or inactive userType: ${invalidType}`, status: 400 };
            }

            // Actor khud jitne userType tak restricted hai, usse zyada
            // kisi doosre role ko nahi de sakta (per module).
            for (const entry of entriesWithTypes) {
                const moduleName = moduleIdToName.get(entry.moduleId);
                if (!moduleName) continue;
                const { restricted: actorRestricted, allowedTypes: actorTypes } =
                    await getEffectiveAllowedUserTypes(actorId, moduleName, 'canWrite');
                if (!actorRestricted) continue;

                const requestedTypes = entry.allowedUserTypes.map(t => String(t).trim().toLowerCase()).filter(Boolean);
                const overReach = requestedTypes.find(t => !actorTypes.includes(t));
                if (overReach) {
                    return {
                        error: `You can only assign your allowed userTypes. '${overReach}' is not allowed.`,
                        status: 403,
                    };
                }
            }
        }

        const results = await Promise.all(
            permissionsArray.map(async ({ roleId, moduleId, canRead, canWrite, canUpdate, canDelete, allowedUserTypes }) => {
                const normalizedTypes = Array.isArray(allowedUserTypes)
                    ? [...new Set(allowedUserTypes.map(t => String(t).trim().toLowerCase()).filter(Boolean))]
                    : undefined;

                const [perm, created] = await Permission.findOrCreate({
                    where: { roleId, moduleId },
                    defaults: {
                        roleId, moduleId,
                        canRead: canRead ?? false,
                        canWrite: canWrite ?? false,
                        canUpdate: canUpdate ?? false,
                        canDelete: canDelete ?? false,
                        allowedUserTypes: normalizedTypes ?? [],
                    },
                });

                if (!created) {
                    const updates = {};
                    if (canRead !== undefined) updates.canRead = canRead;
                    if (canWrite !== undefined) updates.canWrite = canWrite;
                    if (canUpdate !== undefined) updates.canUpdate = canUpdate;
                    if (canDelete !== undefined) updates.canDelete = canDelete;
                    if (normalizedTypes !== undefined) updates.allowedUserTypes = normalizedTypes;
                    await Permission.update(updates, { where: { roleId, moduleId } });
                    return { data: await Permission.findOne({ where: { roleId, moduleId } }), created: false };
                }

                return { data: perm, created: true };
            })
        );

        await Promise.all([
            ...roleIds.map(id => _invalidateRoleCache(id)),
            _invalidateRolesListCache(brandId),
        ]);

        return { data: results };
    }

    // ── REMOVE PERMISSION ──────────────────────────────────────────────
    static async removePermission({ roleId, moduleId }, req) {
        const { brandId } = req.user;

        const role = await Role.findOne({ where: { id: roleId, brandId } });
        if (!role) return { error: 'Role not found or access denied', status: 404 };

        const deleted = await Permission.destroy({ where: { roleId, moduleId } });
        if (!deleted) return { error: 'Permission not found', status: 404 };

        await _invalidateRoleCache(roleId);
        await _invalidateRolesListCache(brandId);
        return { data: null };
    }

    // ── GET AVAILABLE MODULES ──────────────────────────────────────────
    static async getAvailableModules(req) {
        const { userId, userType } = req.user;
        if (!userId) return [];

        // ⭐ FIX — super_admin/ens don't have their own UserRole/Permission
        // rows (they bypass RBAC entirely, by design). The old code below
        // computed "my own flags" purely from those rows, so for a
        // super_admin `flagsByModule` was always empty → this returned []
        // → the frontend fell back to deriving modules from the ROLE
        // being viewed, whose module objects don't carry `myPermissions` →
        // every checkbox displayed (and saved!) as false, silently
        // wiping out real, already-saved permissions on save. super_admin
        // conceptually has full access to every active module, so give
        // them that explicitly instead of falling through the RBAC path.
        if (userType === 'super_admin' || userType === 'ens') {
            const allModules = await Module.findAll({
                where: { isActive: true },
                order: [['name', 'ASC']],
            });
            return allModules.map(m => ({
                ...m.toJSON(),
                myPermissions: { canRead: true, canWrite: true, canUpdate: true, canDelete: true },
            }));
        }

        const flagsByModule = await _getUserModuleFlags(userId);

        // ⚠️ FIX: _getUserModuleFlags har us module ka entry banata hai
        // jiske liye actor ke role me Permission ROW exist karti hai —
        // chahe uske sab flags (R/W/U/D) false hi kyun na ho. Aisa row
        // side-effect me ban jaata hai jab kisi bhi role ko Save karte
        // waqt saare modules ke liye row create ho jaate hai (chahe
        // unchecked hi rahe ho). Isliye yahan explicitly filter kar rahe
        // hai — module tabhi "available" mana jayega jab actor ke paas
        // us par kam se kam EK flag genuinely true ho. Warna actor ko
        // apne khud ke access se zyada modules dikh jaate the (jaise
        // "store manager" ko sirf 4 allowed the, par 13 dikh rahe the).
        const genuinelyAllowed = [...flagsByModule.entries()].filter(
            ([, f]) => f.canRead || f.canWrite || f.canUpdate || f.canDelete,
        );
        if (!genuinelyAllowed.length) return [];

        const allowedFlagsMap = new Map(genuinelyAllowed);

        const modules = await Module.findAll({
            where: { id: [...allowedFlagsMap.keys()], isActive: true },
            order: [['name', 'ASC']],
        });

        // ✅ har module ke sath actor ki apni R/W/U/D flags bhi bhej do —
        // frontend isse checkboxes ko disable/hide karega jo actor khud
        // allowed nahi hai (warna wo kisi role ko apne se zyada de sakta)
        return modules.map(m => ({
            ...m.toJSON(),
            myPermissions: allowedFlagsMap.get(m.id) || {
                canRead: false, canWrite: false, canUpdate: false, canDelete: false,
            },
        }));
    }
}