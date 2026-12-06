import { Op } from 'sequelize';
import { User, Role, UserRole, Permission, Module } from '../../../../shared/models/index.js';

// ─────────────────────────────────────────────────────────────────────────────
// UNIFIED USERS SERVICE
//
// ⚠️ PEHLE: alag-alag microservices me hardcoded userType branches the
// (integration-service → admin-users, manager-service → staff). Frontend ko
// pata hona padta tha "kis type ke user ke liye kaunsa service/URL hit karna
// hai". Naya type (distributor, HR) aane par phir se ek naya service/route
// banana padta — scale hi nahi karta tha.
//
// ✅ AB: ek hi generic service — sabhi userType (admin, staff, distributor,
// HR, jo bhi) isi se CRUD hote hai. Route-level middleware
// (requirePermissionForUserType / requirePermissionForTargetUser) pehle hi
// decide kar leta hai ki caller ko permission hai ya nahi — is service ke
// andar sirf BRAND-SCOPING (req.user.brandId) ka kaam hai, koi userType
// hierarchy hardcode nahi hai.
//
// 'ens' iska istisna hai — wo global hai (kisi brand se scoped nahi),
// isliye unke liye brandId filter skip hota hai (route khud unhe bypass
// permission de chuka hota hai).
// ─────────────────────────────────────────────────────────────────────────────
export class UserService {

  // ───────────────────────────────────────────────────────────────────────
  // GET ALL — userType query param se filter, brandId se scope
  // GET /api/users/getAll?userType=staff&page=1&limit=10&search=&isActive=
  // ───────────────────────────────────────────────────────────────────────
  static async getAllUsers(req) {
    let { page = 1, limit = 10, search, isActive, userType: filterType } = req.query;
    page = Number(page);
    limit = Number(limit);
    if (search?.trim()) page = 1;
    const offset = (page - 1) * limit;
    const { userType: callerType, brandId } = req.user;

    const whereClause = {};

    // ✅ ENS and Super Admin: sirf apni brand ke users dekh sakte hain (same scope)
    // Other callers: store-level ya own data
    if (callerType === 'ens' || callerType === 'super_admin') {
      whereClause.brandId = brandId;  // ← Only their brand
      if (filterType) whereClause.userType = filterType;
    } else {
      // sabhi other callers (admin, managers, staff)
      // sirf apni hi BRAND ke users dekhenge
      whereClause.brandId = brandId;
      if (filterType) whereClause.userType = filterType;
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
        model: Role, as: 'roles', through: { attributes: [] },
        attributes: ['id', 'name', 'type'],
        include: [{
          model: Permission, as: 'permissions',
          include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
        }],
      }],
      order: [['createdAt', 'DESC']],
      limit,
      offset,
      distinct: true,
    });

    return { totalRecords: count, totalPages: Math.ceil(count / limit), currentPage: page, limit, data: rows };
  }

  // ───────────────────────────────────────────────────────────────────────
  // GET BY ID
  // (route-level requirePermissionForTargetUser already verify kar chuka hai
  // ki ye target user isi brand ka hai aur caller ke paas uske type ki
  // canRead permission hai — yaha sirf data fetch karna hai)
  // ───────────────────────────────────────────────────────────────────────
  static async getUserById(id, req) {
    const { userType: callerType, brandId } = req.user;
    const whereClause = { id };
    // ENS and Super Admin: only see their brand (same scope)
    whereClause.brandId = brandId;

    return await User.findOne({
      where: whereClause,
      attributes: { exclude: ['password'] },
      include: [{
        model: Role, as: 'roles', through: { attributes: [] },
        attributes: ['id', 'name', 'type'],
        include: [{
          model: Permission, as: 'permissions',
          include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
        }],
      }],
    });
  }

  // ───────────────────────────────────────────────────────────────────────
  // UPDATE — name aur isActive update ho sakta hai
  // ───────────────────────────────────────────────────────────────────────
  static async updateUser(id, req) {
    const { name, isActive } = req.body;
    const { userType: callerType, brandId, userId: actorId } = req.user;

    const whereClause = { id };
    // ENS and Super Admin: only see their brand
    whereClause.brandId = brandId;

    const user = await User.findOne({ where: whereClause });
    if (!user) return { error: 'User not found or access denied', status: 404 };

    const updateData = { updatedBy: actorId };
    if (name !== undefined) updateData.name = name.trim();
    if (isActive !== undefined) updateData.isActive = isActive;

    await User.update(updateData, { where: { id } });
    const updated = await User.findOne({ where: { id }, attributes: { exclude: ['password'] } });
    return { data: updated };
  }

  // ───────────────────────────────────────────────────────────────────────
  // DELETE
  // ───────────────────────────────────────────────────────────────────────
  static async deleteUser(id, req) {
    const { userType: callerType, brandId } = req.user;

    const whereClause = { id };
    // ENS and Super Admin: only see their brand
    whereClause.brandId = brandId;

    const user = await User.findOne({ where: whereClause });
    if (!user) return { error: 'User not found or access denied', status: 404 };

    await UserRole.destroy({ where: { userId: id } });
    await User.destroy({ where: { id } });
    return { data: null };
  }

  // ───────────────────────────────────────────────────────────────────────
  // ASSIGN ROLE — target user aur role dono isi brand ke hone chahiye
  // ───────────────────────────────────────────────────────────────────────
  static async assignRole(targetUserId, roleId, req) {
    const { userId: actorId, brandId } = req.user;

    const role = await Role.findOne({ where: { id: roleId, brandId } });
    if (!role) return { error: 'Role not found or does not belong to your brand', status: 404 };

    const [userRole, created] = await UserRole.findOrCreate({
      where: { userId: targetUserId, roleId },
      defaults: { userId: targetUserId, roleId, assignedBy: actorId },
    });
    return { data: userRole, created };
  }

  // ───────────────────────────────────────────────────────────────────────
  // REVOKE ROLE
  // ───────────────────────────────────────────────────────────────────────
  static async revokeRole(targetUserId, roleId) {
    const deleted = await UserRole.destroy({ where: { userId: targetUserId, roleId } });
    if (!deleted) return { error: 'Assignment not found', status: 404 };
    return { data: null };
  }

  // ───────────────────────────────────────────────────────────────────────
  // GET AVAILABLE MODULES — caller ke khud ke ACTUALLY-ON modules
  // (permission-assign dropdown ke liye)
  // ───────────────────────────────────────────────────────────────────────
  static async getAvailableModules(req) {
    const { userId } = req.user;
    if (!userId) return [];

    const userRoles = await UserRole.findAll({
      where: { userId },
      include: [{
        model: Role, as: 'role',
        include: [{
          model: Permission, as: 'permissions',
          attributes: ['moduleId', 'canRead', 'canWrite', 'canUpdate', 'canDelete'],
        }],
      }],
    });

    const moduleIds = new Set();
    userRoles.forEach(ur => {
      ur.role?.permissions?.forEach(p => {
        if (p.canRead || p.canWrite || p.canUpdate || p.canDelete) moduleIds.add(p.moduleId);
      });
    });
    if (!moduleIds.size) return [];

    return await Module.findAll({ where: { id: [...moduleIds], isActive: true }, order: [['name', 'ASC']] });
  }
}
// import { Op } from 'sequelize';
// import { User, Role, UserRole } from '../../../../shared/models/index.js';

// export class UserService {

//   static async getAllUsers(req) {
//     let { page = 1, limit = 10, search, userType: filterType } = req.query;
//     page = Number(page);
//     limit = Number(limit);
//     if (search?.trim()) page = 1;
//     const offset = (page - 1) * limit;
//     const { userType, brandId, userId } = req.user;

//     const whereClause = {};
//     if (userType === 'ens') {
//       if (filterType) whereClause.userType = filterType;
//     } else if (userType === 'super_admin') {
//       whereClause.brandId = userId;
//       if (filterType) whereClause.userType = filterType;
//     } else if (userType === 'admin') {
//       whereClause.brandId = brandId;
//       whereClause.userType = 'staff';
//       whereClause.parentId = userId;
//     } else {
//       whereClause.id = userId;
//     }

//     if (search?.trim()) {
//       whereClause[Op.or] = [
//         { name: { [Op.iLike]: `%${search.trim()}%` } },
//         { email: { [Op.iLike]: `%${search.trim()}%` } },
//       ];
//     }

//     const { count, rows } = await User.findAndCountAll({
//       where: whereClause,
//       attributes: { exclude: ['password'] },
//       include: [{ model: Role, as: 'roles', through: { attributes: [] }, attributes: ['id', 'name'] }],
//       order: [['createdAt', 'DESC']],
//       limit,
//       offset,
//     });

//     return { totalRecords: count, totalPages: Math.ceil(count / limit), currentPage: page, limit, data: rows };
//   }

//   static async getUserById(id, req) {
//     const { userType, brandId, userId } = req.user;
//     const whereClause = { id };
//     if (userType === 'super_admin') whereClause.brandId = userId;
//     else if (userType === 'admin') whereClause.brandId = brandId;
//     else if (userType === 'staff') whereClause.id = userId;

//     return await User.findOne({
//       where: whereClause,
//       attributes: { exclude: ['password'] },
//       include: [{ model: Role, as: 'roles', through: { attributes: [] } }],
//     });
//   }

//   static async updateUser(id, req) {
//     const { name, isActive } = req.body;
//     const { userType, brandId, userId } = req.user;

//     const whereClause = { id };
//     if (userType === 'super_admin') whereClause.brandId = userId;
//     else if (userType === 'admin') { whereClause.brandId = brandId; whereClause.parentId = userId; }
//     else if (userType === 'staff') whereClause.id = userId;

//     const user = await User.findOne({ where: whereClause });
//     if (!user) return { error: 'User not found or access denied', status: 404 };

//     const updateData = { updatedBy: userId };
//     if (name !== undefined) updateData.name = name.trim();
//     if (isActive !== undefined) updateData.isActive = isActive;

//     await User.update(updateData, { where: whereClause });
//     const updated = await User.findOne({ where: { id }, attributes: { exclude: ['password'] } });
//     return { data: updated };
//   }

//   static async deleteUser(id, req) {
//     const { userType, brandId, userId } = req.user;
//     const whereClause = { id };
//     if (userType === 'super_admin') whereClause.brandId = userId;
//     else if (userType === 'admin') { whereClause.brandId = brandId; whereClause.parentId = userId; }

//     const user = await User.findOne({ where: whereClause });
//     if (!user) return { error: 'User not found or access denied', status: 404 };

//     await User.destroy({ where: whereClause });
//     return { data: null };
//   }

//   static async assignRole(targetUserId, roleId, assignedBy) {
//     const [userRole, created] = await UserRole.findOrCreate({
//       where: { userId: targetUserId, roleId },
//       defaults: { userId: targetUserId, roleId, assignedBy },
//     });
//     return { data: userRole, created };
//   }

//   static async revokeRole(targetUserId, roleId) {
//     const deleted = await UserRole.destroy({ where: { userId: targetUserId, roleId } });
//     if (!deleted) return { error: 'Assignment not found', status: 404 };
//     return { data: null };
//   }
// }