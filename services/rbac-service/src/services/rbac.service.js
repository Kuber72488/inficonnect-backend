import { Op } from 'sequelize';
import { Role, Permission, UserRole, User, Module, UserType, sequelize } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { superAdminRoleGuard } from '../../../../shared/helpers/superAdminRole.js';

const CACHE_TTL = 1;

export class RBACService {

  // ── MODULES ────────────────────────────────────────────────────

  static async getAllModules(req) {
    let { page = 1, limit = 50, search } = req.query;
    page = Number(page); limit = Number(limit);
    if (search?.trim()) page = 1;

    const cacheKey = `modules:all:${page}:${limit}:${search?.trim() || ''}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const offset = (page - 1) * limit;
    const whereClause = {};
    if (search?.trim()) whereClause.name = { [Op.iLike]: `%${search.trim()}%` };
    const { count, rows } = await Module.findAndCountAll({ where: whereClause, order: [['id', 'ASC']], limit, offset });
    const result = { totalRecords: count, totalPages: Math.ceil(count / limit), currentPage: page, limit, data: rows };

    await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
    return result;
  }

  static async getModuleById(id) {
    const cacheKey = `modules:${id}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const mod = await Module.findOne({ where: { id } });
    if (mod) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(mod));
    return mod;
  }

  static async createModule({ name, description, createdBy }) {
    const existing = await Module.findOne({ where: { name: name.trim() } });
    if (existing) return { error: 'Module already exists', status: 409 };
    const mod = await Module.create({ name: name.trim(), description, createdBy });

    const allRoles = await Role.findAll({ attributes: ['id'] });
    if (allRoles.length) {
      await Permission.bulkCreate(
        allRoles.map(role => ({
          roleId: role.id,
          moduleId: mod.id,
          brandId: null,
          canRead: false,
          canWrite: false,
          canUpdate: false,
          canDelete: false,
        })),
        { ignoreDuplicates: true }
      );

      await Promise.all(allRoles.map(role => RBACService._invalidateRoleCache(role.id)));
      await RBACService._invalidateAllRolesListCache();
    }

    await RBACService._invalidateModuleCache();
    return { data: mod };
  }

  static async updateModule(id, { name, description, isActive }) {
    const mod = await Module.findOne({ where: { id } });
    if (!mod) return { error: 'Module not found', status: 404 };
    if (name) {
      const dup = await Module.findOne({ where: { name: name.trim(), id: { [Op.ne]: id } } });
      if (dup) return { error: 'Module name already exists', status: 409 };
    }
    await Module.update(
      { ...(name && { name: name.trim() }), ...(description !== undefined && { description }), ...(isActive !== undefined && { isActive }) },
      { where: { id } }
    );
    await RBACService._invalidateModuleCache(id);
    return { data: await Module.findOne({ where: { id } }) };
  }

  static async deleteModule(id) {
    const mod = await Module.findOne({ where: { id } });
    if (!mod) return { error: 'Module not found', status: 404 };
    await Module.destroy({ where: { id } });
    await RBACService._invalidateModuleCache(id);
    return { data: null };
  }

  // ── ROLES ─────────────────────────────────────────────────────
  static async getAllRoles(req) {
    let { page = 1, limit = 50, search, isActive } = req.query;
    page = Number(page); limit = Number(limit);
    if (search?.trim()) page = 1;
    const { userType, userId } = req.user;

    const cacheKey = `roles:all:${userId}:${page}:${limit}:${search?.trim() || ''}:${isActive ?? ''}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const offset = (page - 1) * limit;
    const whereClause = {};
    if (userType === 'super_admin') whereClause.brandId = userId;
    if (search?.trim()) whereClause.name = { [Op.iLike]: `%${search.trim()}%` };
    if (isActive !== undefined) whereClause.isActive = isActive === 'true';

    const { count, rows } = await Role.findAndCountAll({
      where: whereClause,
      include: [
        {
          model: Permission,
          as: 'permissions',
          where: { brandId: null },
          required: false,
          include: [{ model: Module, as: 'module', attributes: ['id', 'name'], where: { isActive: true }, required: false }],
        },
        {
          model: User,
          as: 'creator',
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

    const result = { totalRecords: count, totalPages: Math.ceil(count / limit), currentPage: page, limit, data: formattedRows };

    await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
    return result;
  }

  static async getRoleById(id, req) {
    const { userType, userId } = req.user;

    const cacheKey = `roles:${id}:${userId}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const whereClause = { id };
    if (userType === 'super_admin') whereClause.brandId = userId;
    const role = await Role.findOne({
      where: whereClause,
      include: [
        {
          model: Permission,
          as: 'permissions',
          where: { brandId: null },
          required: false,
          include: [{ model: Module, as: 'module', attributes: ['id', 'name'], where: { isActive: true }, required: false }],
        },
        {
          model: User,
          as: 'creator',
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

  static async getRolePermissions(roleId, req) {
    const { userType, userId } = req.user;

    const cacheKey = `roles:permissions:${roleId}:${userId}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const whereRole = { id: roleId };
    if (userType === 'super_admin') whereRole.brandId = userId;
    const role = await Role.findOne({
      where: whereRole,
      include: [{
        model: Permission,
        as: 'permissions',
        where: { brandId: null },
        required: false,
        include: [{ model: Module, as: 'module', attributes: ['id', 'name', 'description'], where: { isActive: true }, required: false }],
      }],
    });
    if (!role) return null;

    await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(role.permissions));
    return role.permissions;
  }

  // ── MY CREATED ROLES (roles created by current user) ────────────────
  static async getMyCreatedRoles(req) {
    let { page = 1, limit = 50, search, isActive } = req.query;
    page = Number(page); limit = Number(limit);
    if (search?.trim()) page = 1;
    const { userId } = req.user;

    const cacheKey = `roles:mine:${userId}:${page}:${limit}:${search?.trim() || ''}:${isActive ?? ''}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const offset = (page - 1) * limit;
    const whereClause = { createdBy: userId };
    if (search?.trim()) whereClause.name = { [Op.iLike]: `%${search.trim()}%` };
    if (isActive !== undefined) whereClause.isActive = isActive === 'true';

    const { count, rows } = await Role.findAndCountAll({
      where: whereClause,
      include: [
        {
          model: Permission,
          as: 'permissions',
          where: { brandId: null },
          required: false,
          include: [{ model: Module, as: 'module', attributes: ['id', 'name'], where: { isActive: true }, required: false }],
        },
        {
          model: User,
          as: 'creator',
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

    const result = { totalRecords: count, totalPages: Math.ceil(count / limit), currentPage: page, limit, data: formattedRows };

    await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
    return result;
  }

  // ── ROLES BY BRAND (filtered by brandId query parameter) ─────────
  static async getRolesByBrand(req) {
    let { page = 1, limit = 50, search, isActive, brandId } = req.query;
    page = Number(page); limit = Number(limit);
    if (search?.trim()) page = 1;

    if (!brandId) {
      return { error: 'brandId query param is required', status: 400 };
    }

    const cacheKey = `roles:byBrand:${brandId}:${page}:${limit}:${search?.trim() || ''}:${isActive ?? ''}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const offset = (page - 1) * limit;
    const whereClause = { brandId };
    if (search?.trim()) whereClause.name = { [Op.iLike]: `%${search.trim()}%` };
    if (isActive !== undefined) whereClause.isActive = isActive === 'true';

    const { count, rows } = await Role.findAndCountAll({
      where: whereClause,
      include: [
        {
          model: Permission,
          as: 'permissions',
          where: { brandId: null },
          required: false,
          include: [{ model: Module, as: 'module', attributes: ['id', 'name'], where: { isActive: true }, required: false }],
        },
        {
          model: User,
          as: 'creator',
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

    const result = { totalRecords: count, totalPages: Math.ceil(count / limit), currentPage: page, limit, data: formattedRows };

    await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
    return result;
  }

  // ── CREATE / UPDATE / DELETE ROLES ────────────────────────────

  // Role-level permission validation: at least one permission (read/write/update/delete)
  // must be assigned on ANY one module. Combinations and multiple modules are allowed,
  // and not every module needs a permission — one across all modules is enough.
  static _hasAtLeastOnePermission(permissions) {
    return Array.isArray(permissions) &&
      permissions.some(p => p && (p.canRead || p.canWrite || p.canUpdate || p.canDelete));
  }

  static async _validateRolePermissions(permissions) {
    // ✅ RULE: Cannot have Write/Update/Delete without Read
    for (let i = 0; i < permissions.length; i++) {
      const p = permissions[i];
      if (!p.canRead && (p.canWrite || p.canUpdate || p.canDelete)) {
        return { error: `Module ${p.moduleId}: Cannot have Write, Update, or Delete permissions without Read permission.`, status: 400 };
      }
    }

    const moduleIds = [...new Set(permissions.map(p => p.moduleId))];
    const modules = await Module.findAll({ where: { id: moduleIds, isActive: true } });
    const validModuleIds = new Set(modules.map(m => m.id));
    const invalidModule = permissions.find(p => !validModuleIds.has(p.moduleId));
    if (invalidModule) return { error: `Module not found or inactive: ${invalidModule.moduleId}`, status: 404 };

    const allTypeNames = [
      ...new Set(
        permissions.flatMap(p => Array.isArray(p.allowedUserTypes) ? p.allowedUserTypes : [])
          .map(t => String(t).trim().toLowerCase())
          .filter(Boolean)
      ),
    ];
    if (allTypeNames.length) {
      const validTypes = await UserType.findAll({ where: { name: allTypeNames, isActive: true } });
      const validTypeNames = new Set(validTypes.map(t => t.name));
      const invalidType = allTypeNames.find(t => !validTypeNames.has(t));
      if (invalidType) return { error: `Invalid or inactive userType: ${invalidType}`, status: 400 };
    }
    return null;
  }

  // Full-sync a role's global (brandId: null) permissions inside a transaction:
  // wipe the existing set and recreate it from the payload, so the stored permissions
  // exactly mirror what was sent (entries deduped by moduleId, last one wins).
  static async _persistRolePermissions(roleId, permissions, t) {
    const byModule = new Map();
    for (const p of permissions) {
      const normalizedTypes = Array.isArray(p.allowedUserTypes)
        ? [...new Set(p.allowedUserTypes.map(x => String(x).trim().toLowerCase()).filter(Boolean))]
        : [];
      byModule.set(p.moduleId, {
        roleId,
        moduleId: p.moduleId,
        brandId: null,
        canRead: !!p.canRead,
        canWrite: !!p.canWrite,
        canUpdate: !!p.canUpdate,
        canDelete: !!p.canDelete,
        allowedUserTypes: normalizedTypes,
      });
    }
    await Permission.destroy({ where: { roleId, brandId: null }, transaction: t });
    await Permission.bulkCreate([...byModule.values()], { transaction: t });
  }

  static async createRole({ name, description, type, permissions }, req) {
    const { userId } = req.user;
    const brandId = userId;

    const superAdminError = superAdminRoleGuard(req.user, name);
    if (superAdminError) return superAdminError;

    if (!RBACService._hasAtLeastOnePermission(permissions)) {
      return { error: 'At least one permission is required to create a role.', status: 400 };
    }

    const userTypeRecord = await UserType.findOne({ where: { name: type, isActive: true } });
    if (!userTypeRecord) return { error: 'Invalid role type', status: 400 };

    const existing = await Role.findOne({
      where: {
        name: { [Op.iLike]: name.trim() },
        brandId,
      },
    });
    if (existing) return { error: 'Role already exists for this brand', status: 409 };

    const permError = await RBACService._validateRolePermissions(permissions);
    if (permError) return permError;

    const role = await sequelize.transaction(async (t) => {
      const created = await Role.create({
        name: name.trim(),
        description,
        type,
        brandId,
        createdBy: userId,
      }, { transaction: t });
      await RBACService._persistRolePermissions(created.id, permissions, t);
      return created;
    });

    await RBACService._invalidateRoleCache(role.id);
    await RBACService._invalidateRolesListCache(userId);
    return { data: role };
  }

  static async updateRole(id, { name, description, isActive, permissions }, req) {
    const { userType, userId } = req.user;
    const whereClause = { id };
    if (userType === 'super_admin') whereClause.brandId = userId;
    const role = await Role.findOne({ where: whereClause });
    if (!role) return { error: 'Role not found or access denied', status: 404 };
    const superAdminError = superAdminRoleGuard(req.user, name, role.name);
    if (superAdminError) return superAdminError;

    if (!RBACService._hasAtLeastOnePermission(permissions)) {
      return { error: 'At least one permission is required to update a role.', status: 400 };
    }
    if (name) {
      const dup = await Role.findOne({
        where: {
          name: { [Op.iLike]: name.trim() },
          brandId: role.brandId,
          id: { [Op.ne]: id },
        },
      });
      if (dup) return { error: 'Role already exists for this brand', status: 409 };
    }

    const permError = await RBACService._validateRolePermissions(permissions);
    if (permError) return permError;

    await sequelize.transaction(async (t) => {
      await Role.update(
        {
          ...(name && { name: name.trim() }),
          ...(description !== undefined && { description }),
          ...(isActive !== undefined && { isActive }),
        },
        { where: { id }, transaction: t }
      );
      await RBACService._persistRolePermissions(id, permissions, t);
    });

    await RBACService._invalidateRoleCache(id);
    await RBACService._invalidateRolesListCache(userId);
    return { data: await Role.findOne({ where: { id } }) };
  }

  static async deleteRole(id, req) {
    const { userType, userId } = req.user;
    const whereClause = { id };
    if (userType === 'super_admin') whereClause.brandId = userId;
    const role = await Role.findOne({ where: whereClause });
    if (!role) return { error: 'Role not found or access denied', status: 404 };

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

    await sequelize.transaction(async (t) => {
      await Permission.destroy({ where: { roleId: id }, transaction: t });
      await Role.destroy({ where: { id }, transaction: t });
    });

    await RBACService._invalidateRoleCache(id);
    await RBACService._invalidateRolesListCache(userId);
    return { data: null };
  }

  // ── PERMISSIONS (role-level, global, brandId: null) ────────────

  static async upsertPermissions(permissionsArray, req) {
    const { userType, userId } = req.user;

    const roleIds = [...new Set(permissionsArray.map(p => p.roleId))];
    const moduleIds = [...new Set(permissionsArray.map(p => p.moduleId))];

    const whereRole = { id: roleIds };
    if (userType === 'super_admin') whereRole.brandId = userId;
    const roles = await Role.findAll({ where: whereRole });
    const validRoleIds = new Set(roles.map(r => r.id));

    const invalidRole = permissionsArray.find(p => !validRoleIds.has(p.roleId));
    if (invalidRole) return { error: `Role not found or access denied: ${invalidRole.roleId}`, status: 404 };

    const modules = await Module.findAll({ where: { id: moduleIds, isActive: true } });
    const validModuleIds = new Set(modules.map(m => m.id));

    const invalidModule = permissionsArray.find(p => !validModuleIds.has(p.moduleId));
    if (invalidModule) return { error: `Module not found or inactive: ${invalidModule.moduleId}`, status: 404 };

    // ✅ Validate allowedUserTypes if provided in the request
    const allTypeNames = [
      ...new Set(
        permissionsArray.flatMap(p => Array.isArray(p.allowedUserTypes) ? p.allowedUserTypes : [])
          .map(t => String(t).trim().toLowerCase())
          .filter(Boolean)
      ),
    ];
    if (allTypeNames.length) {
      const validTypes = await UserType.findAll({ where: { name: allTypeNames, isActive: true } });
      const validTypeNames = new Set(validTypes.map(t => t.name));
      const invalidType = allTypeNames.find(t => !validTypeNames.has(t));
      if (invalidType) return { error: `Invalid or inactive userType: ${invalidType}`, status: 400 };
    }

    // ✅ Validate: Each entry in the request must have at least one active permission flag
    const invalidEntry = permissionsArray.find(
      p => !p.canRead && !p.canWrite && !p.canUpdate && !p.canDelete
    );
    if (invalidEntry) {
      return {
        error: `Permission entry for roleId=${invalidEntry.roleId}, moduleId=${invalidEntry.moduleId} must have at least one of canRead, canWrite, canUpdate, or canDelete set to true.`,
        status: 400,
      };
    }

    // ✅ Validate: After upsert, each affected role must retain at least one active permission
    for (const roleId of roleIds) {
      // Get existing permissions for this role excluding modules being upserted
      const incomingModuleIds = permissionsArray
        .filter(p => p.roleId === roleId)
        .map(p => p.moduleId);

      const existingOtherPerms = await Permission.findAll({
        where: {
          roleId,
          brandId: null,
          moduleId: { [Op.notIn]: incomingModuleIds },
          [Op.or]: [
            { canRead: true },
            { canWrite: true },
            { canUpdate: true },
            { canDelete: true },
          ],
        },
      });

      const incomingHasActive = permissionsArray
        .filter(p => p.roleId === roleId)
        .some(p => p.canRead || p.canWrite || p.canUpdate || p.canDelete);

      if (!incomingHasActive && existingOtherPerms.length === 0) {
        return {
          error: `Role (id=${roleId}) must retain at least one active permission (canRead, canWrite, canUpdate, or canDelete).`,
          status: 400,
        };
      }
    }

    const results = await Promise.all(
      permissionsArray.map(async ({ roleId, moduleId, canRead, canWrite, canUpdate, canDelete, allowedUserTypes }) => {
        const normalizedTypes = Array.isArray(allowedUserTypes)
          ? [...new Set(allowedUserTypes.map(t => String(t).trim().toLowerCase()).filter(Boolean))]
          : undefined;

        const [perm, created] = await Permission.findOrCreate({
          where: { roleId, moduleId, brandId: null },
          defaults: {
            roleId, moduleId, brandId: null,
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
          await Permission.update(updates, { where: { roleId, moduleId, brandId: null } });
          const updated = await Permission.findOne({ where: { roleId, moduleId, brandId: null } });
          return { data: updated, created: false };
        }

        return { data: perm, created: true };
      })
    );

    await Promise.all([
      ...roleIds.map(id => RBACService._invalidateRoleCache(id)),
      RBACService._invalidateRolesListCache(userId),
    ]);

    return { data: results };
  }

  static async removePermission({ roleId, moduleId }, req) {
    const { userType, userId } = req.user;
    const whereRole = { id: roleId };
    if (userType === 'super_admin') whereRole.brandId = userId;
    const role = await Role.findOne({ where: whereRole });
    if (!role) return { error: 'Role not found or access denied', status: 404 };

    // ✅ Validate: Ensure removing this permission won't leave the role with zero active permissions
    const remainingActivePerms = await Permission.count({
      where: {
        roleId,
        brandId: null,
        moduleId: { [Op.ne]: moduleId },
        [Op.or]: [
          { canRead: true },
          { canWrite: true },
          { canUpdate: true },
          { canDelete: true },
        ],
      },
    });

    if (remainingActivePerms === 0) {
      // Check if the permission being removed is currently active
      const targetPerm = await Permission.findOne({ where: { roleId, moduleId, brandId: null } });
      if (!targetPerm) return { error: 'Permission not found', status: 404 };
      const isActive = targetPerm.canRead || targetPerm.canWrite || targetPerm.canUpdate || targetPerm.canDelete;
      if (isActive) {
        return {
          error: 'Cannot remove the last active permission. A role must always have at least one active permission.',
          status: 400,
        };
      }
    }

    const deleted = await Permission.destroy({ where: { roleId, moduleId, brandId: null } });
    if (!deleted) return { error: 'Permission not found', status: 404 };
    await RBACService._invalidateRoleCache(roleId);
    await RBACService._invalidateRolesListCache(userId);
    return { data: null };
  }

  // ── PERMISSION CHECK (effective: brand override > global) ──────

  static async hasPermission({ userId, moduleName, action, brandId = null }) {
    const cacheKey = `perm:${userId}:${moduleName}:${action}:${brandId ?? 'global'}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached !== null) return cached === '1';

    const user = await User.findOne({
      where: { id: userId },
      include: [{
        model: Role, as: 'roles',
        include: [{
          model: Permission, as: 'permissions',
          where: brandId ? { [Op.or]: [{ brandId: null }, { brandId }] } : { brandId: null },
          required: false,
          include: [{ model: Module, as: 'module' }],
        }],
      }],
    });
    if (!user) { await redisClient.setEx(cacheKey, CACHE_TTL, '0'); return false; }

    let allowed = false;
    for (const role of user.roles || []) {
      const perms = (role.permissions || []).filter(p => p.module?.name?.toLowerCase() === moduleName.toLowerCase());
      const override = perms.find(p => p.brandId === brandId);
      const global = perms.find(p => p.brandId === null);
      const effective = override || global;
      if (effective && effective[action] === true) { allowed = true; break; }
    }

    await redisClient.setEx(cacheKey, CACHE_TTL, allowed ? '1' : '0');
    return allowed;
  }

  // ── CACHE INVALIDATION HELPERS ────────────────────────────────

  static async _invalidateModuleCache(id = null) {
    const redisClient = await getRedisClient();
    if (id) await redisClient.del(`modules:${id}`);
    const keys = await redisClient.keys('modules:all:*');
    if (keys.length) await redisClient.del(keys);
  }

  static async _invalidateRolesListCache(userId) {
    const redisClient = await getRedisClient();
    const keys1 = await redisClient.keys(`roles:all:${userId}:*`);
    const keys2 = await redisClient.keys(`roles:byBrand:${userId}:*`); // brandId is set to userId during role creation
    const keys3 = await redisClient.keys(`roles:mine:${userId}:*`);
    const keys = [...keys1, ...keys2, ...keys3];
    if (keys.length) await redisClient.del(keys);
  }

  static async _invalidateAllRolesListCache() {
    const redisClient = await getRedisClient();
    const keys1 = await redisClient.keys('roles:all:*');
    const keys2 = await redisClient.keys('roles:mine:*');
    const keys3 = await redisClient.keys('roles:byBrand:*');
    const keys = [...keys1, ...keys2, ...keys3];
    if (keys.length) await redisClient.del(keys);
  }

  static async _invalidateRoleCache(roleId) {
    const redisClient = await getRedisClient();
    const roleKeys = await redisClient.keys(`roles:${roleId}:*`);
    if (roleKeys.length) await redisClient.del(roleKeys);
    const permKeys = await redisClient.keys(`roles:permissions:${roleId}:*`);
    if (permKeys.length) await redisClient.del(permKeys);
    const userRoles = await UserRole.findAll({ where: { roleId } });
    for (const ur of userRoles) {
      const keys = await redisClient.keys(`perm:${ur.userId}:*`);
      if (keys.length) await redisClient.del(keys);
    }
  }
}