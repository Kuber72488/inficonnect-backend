import bcrypt from 'bcryptjs';
import { Op } from 'sequelize';
import { User, Role, UserRole, Permission, Module } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';

// ─────────────────────────────────────────────────────────────────────────────
// PRIVATE HELPER — Redis permissions cache clear karo jab bhi user update ho
// ─────────────────────────────────────────────────────────────────────────────
async function _invalidateUserPermissionsCache(userId) {
    const redisClient = await getRedisClient();
    await redisClient.del(`permissions:${userId}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// PRIVATE HELPER — Role valid hai aur brand ka hai ye verify karo
// ─────────────────────────────────────────────────────────────────────────────
async function _validateRoleBelongsToBrand(roleId, brandId) {
    const role = await Role.findOne({
        where: { id: roleId, brandId },
    });
    return !!role;
}

export class SuperAdminUsersService {

    // ─────────────────────────────────────────────────────────────────────────
    // CREATE ADMIN
    // Ab sirf super_admin nahi — koi bhi user (super_admin ya 'Admin' module ki
    // canWrite permission wala admin) yaha pahunch sakta hai (route-level check
    // requirePermission('Admin','canWrite') se ho chuka hai).
    //
    // ⚠️ Pehle yahan `req.user.userId` ko hi naye admin ka brandId bana diya
    // jaata tha — ye sirf tab sahi tha jab caller khud super_admin ho
    // (jiska apna userId === brandId). Agar koi 'admin' (jiska apna userId !=
    // brandId) ye call karta, to naya admin ek GALAT/orphan brandId (calling
    // admin ka apna userId) ke saath ban jaata — poori brand-hierarchy toot jaati.
    //
    // ✅ FIX: ab `req.user.brandId` use karte hai — jo super_admin ke liye
    // unka apna id hota hai, aur admin ke liye unki ASLI brand (super_admin)
    // ka id hota hai. `parentId` = actual creator (req.user.userId) — audit
    // trail ke liye sahi rehta hai.
    // - userType hamesha 'admin' rahega
    // - brandId = shared brand (req.user.brandId)
    // - parentId = jisne actually create kiya (req.user.userId)
    // - roleId optional — agar diya to assign bhi kar do
    // ─────────────────────────────────────────────────────────────────────────
    static async createAdmin(body, req) {
        const { name, email, password, roleId } = body;
        const { userId: creatorId, brandId } = req.user;

        if (!name || !email || !password) {
            return { error: 'name, email and password are required', status: 400 };
        }

        // Email duplicate check
        const existing = await User.findOne({
            where: { email: email.trim().toLowerCase() },
        });
        if (existing) return { error: 'Email already registered', status: 409 };

        // Agar roleId diya hai to validate karo — wo role isi brand ka hona chahiye
        if (roleId) {
            const valid = await _validateRoleBelongsToBrand(roleId, brandId);
            if (!valid) {
                return { error: 'Role not found or does not belong to your brand', status: 404 };
            }
        }

        const hash = await bcrypt.hash(password, 12);

        const admin = await User.create({
            name: name.trim(),
            email: email.trim().toLowerCase(),
            password: hash,
            userType: 'admin',     // hamesha admin
            brandId,                // ✅ shared brand (creator chahe super_admin ho ya admin)
            parentId: creatorId,    // ✅ jisne actually banaya
            createdBy: creatorId,
            updatedBy: creatorId,
        });

        // Role assign karo agar diya tha
        if (roleId) {
            await UserRole.create({
                userId: admin.id,
                roleId: Number(roleId),
                assignedBy: creatorId,
            });
        }

        const { password: _, ...adminData } = admin.toJSON();
        return { data: { ...adminData, roleId: roleId || null } };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // GET ALL ADMINS
    // Brand ke sabhi admin-type users dikhao (req.user.brandId se scoped — ye
    // super_admin ke liye unka apna id, aur kisi permission-wale admin ke liye
    // unki shared brand ka id hota hai)
    // ─────────────────────────────────────────────────────────────────────────
    static async getAllAdmins(req) {
        let { page = 1, limit = 10, search, isActive } = req.query;
        page = Number(page);
        limit = Number(limit);
        if (search?.trim()) page = 1;
        const offset = (page - 1) * limit;

        const { brandId, userId, userType: requesterType } = req.user;

        const whereClause = {
            brandId,
            userType: 'admin',
        };

        // sirf non-super_admin ke liye createdBy filter lagao
        if (requesterType !== 'super_admin') {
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
                    include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
                }],
            }],
            order: [['createdAt', 'DESC']],
            limit,
            offset,
            distinct: true,
        });

        return {
            totalRecords: count,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            limit,
            data: rows,
        };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // GET ADMIN BY ID
    // ─────────────────────────────────────────────────────────────────────────
    static async getAdminById(id, req) {
        const { brandId } = req.user;

        return await User.findOne({
            where: { id, brandId, userType: 'admin' },
            attributes: { exclude: ['password'] },
            include: [{
                model: Role,
                as: 'roles',
                through: { attributes: [] },
                attributes: ['id', 'name', 'type'],
                include: [{
                    model: Permission,
                    as: 'permissions',
                    include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
                }],
            }],
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // UPDATE ADMIN
    // name aur isActive update kar sakte hain — email/password change nahi hoga yahan
    // ─────────────────────────────────────────────────────────────────────────
    static async updateAdmin(id, body, req) {
        const { name, isActive } = body;
        const { userId: actorId, brandId } = req.user;

        const admin = await User.findOne({
            where: { id, brandId, userType: 'admin' },
        });
        if (!admin) return { error: 'Admin not found or access denied', status: 404 };

        const updateData = { updatedBy: actorId };
        if (name !== undefined) updateData.name = name.trim();
        if (isActive !== undefined) updateData.isActive = isActive;

        await User.update(updateData, { where: { id } });
        await _invalidateUserPermissionsCache(id);

        const updated = await User.findOne({
            where: { id },
            attributes: { exclude: ['password'] },
        });
        return { data: updated };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // DELETE ADMIN
    // ─────────────────────────────────────────────────────────────────────────
    static async deleteAdmin(id, req) {
        const { brandId } = req.user;

        const admin = await User.findOne({
            where: { id, brandId, userType: 'admin' },
        });
        if (!admin) return { error: 'Admin not found or access denied', status: 404 };

        // Pehle user_roles hatao, phir user delete karo
        await UserRole.destroy({ where: { userId: id } });
        await User.destroy({ where: { id } });
        await _invalidateUserPermissionsCache(id);

        return { data: null };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // ASSIGN ROLE TO ADMIN
    // Role isi brand ka hona chahiye + target user bhi usi brand ka admin ho
    // ─────────────────────────────────────────────────────────────────────────
    static async assignRole(targetAdminId, roleId, req) {
        const { userId: actorId, brandId } = req.user;

        // Target user verify karo — apne brand ka admin hona chahiye
        const admin = await User.findOne({
            where: { id: targetAdminId, brandId, userType: 'admin' },
        });
        if (!admin) return { error: 'Admin not found or access denied', status: 404 };

        // Role verify karo
        const valid = await _validateRoleBelongsToBrand(roleId, brandId);
        if (!valid) return { error: 'Role not found or does not belong to your brand', status: 404 };

        const [userRole, created] = await UserRole.findOrCreate({
            where: { userId: targetAdminId, roleId },
            defaults: { userId: targetAdminId, roleId, assignedBy: actorId },
        });

        await _invalidateUserPermissionsCache(targetAdminId);
        return { data: userRole, created };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // REVOKE ROLE FROM ADMIN
    // ─────────────────────────────────────────────────────────────────────────
    static async revokeRole(targetAdminId, roleId, req) {
        const { brandId } = req.user;

        // Target user verify karo
        const admin = await User.findOne({
            where: { id: targetAdminId, brandId, userType: 'admin' },
        });
        if (!admin) return { error: 'Admin not found or access denied', status: 404 };

        const deleted = await UserRole.destroy({
            where: { userId: targetAdminId, roleId },
        });
        if (!deleted) return { error: 'Role assignment not found', status: 404 };

        await _invalidateUserPermissionsCache(targetAdminId);
        return { data: null };
    }
}
// import bcrypt from 'bcryptjs';
// import { Op } from 'sequelize';
// import { User, Role, UserRole, Permission, Module } from '../../../../shared/models/index.js';
// import { getRedisClient } from '../../../../shared/utils/redisClient.js';

// // ─────────────────────────────────────────────────────────────────────────────
// // PRIVATE HELPER — Redis permissions cache clear karo jab bhi user update ho
// // ─────────────────────────────────────────────────────────────────────────────
// async function _invalidateUserPermissionsCache(userId) {
//     const redisClient = await getRedisClient();
//     await redisClient.del(`permissions:${userId}`);
// }

// // ─────────────────────────────────────────────────────────────────────────────
// // PRIVATE HELPER — Role valid hai aur superadmin ki brand ka hai ye verify karo
// // ─────────────────────────────────────────────────────────────────────────────
// async function _validateRoleBelongsToSuperAdmin(roleId, superAdminUserId) {
//     const role = await Role.findOne({
//         where: { id: roleId, brandId: superAdminUserId },
//     });
//     return !!role;
// }

// export class SuperAdminUsersService {

//     // ─────────────────────────────────────────────────────────────────────────
//     // CREATE ADMIN
//     // Superadmin apne liye ek admin user create karta hai.
//     // - userType hamesha 'admin' rahega
//     // - brandId = superadmin ka userId (uski apni brand)
//     // - parentId = superadmin ka userId
//     // - roleId optional — agar diya to assign bhi kar do
//     // ─────────────────────────────────────────────────────────────────────────
//     static async createAdmin(body, req) {
//         const { name, email, password, roleId } = body;
//         const { userId: superAdminId } = req.user;

//         if (!name || !email || !password) {
//             return { error: 'name, email and password are required', status: 400 };
//         }

//         // Email duplicate check
//         const existing = await User.findOne({
//             where: { email: email.trim().toLowerCase() },
//         });
//         if (existing) return { error: 'Email already registered', status: 409 };

//         // Agar roleId diya hai to validate karo — wo role superadmin ki brand ka hona chahiye
//         if (roleId) {
//             const valid = await _validateRoleBelongsToSuperAdmin(roleId, superAdminId);
//             if (!valid) {
//                 return { error: 'Role not found or does not belong to your brand', status: 404 };
//             }
//         }

//         const hash = await bcrypt.hash(password, 12);

//         const admin = await User.create({
//             name: name.trim(),
//             email: email.trim().toLowerCase(),
//             password: hash,
//             userType: 'admin',            // hamesha admin
//             brandId: superAdminId,        // superadmin ki brand
//             parentId: superAdminId,       // parent = superadmin
//             createdBy: superAdminId,
//             updatedBy: superAdminId,
//         });

//         // Role assign karo agar diya tha
//         if (roleId) {
//             await UserRole.create({
//                 userId: admin.id,
//                 roleId: Number(roleId),
//                 assignedBy: superAdminId,
//             });
//         }

//         const { password: _, ...adminData } = admin.toJSON();
//         return { data: { ...adminData, roleId: roleId || null } };
//     }

//     // ─────────────────────────────────────────────────────────────────────────
//     // GET ALL ADMINS
//     // Superadmin sirf apne brandId ke admin-type users dekhega
//     // ─────────────────────────────────────────────────────────────────────────
//     static async getAllAdmins(req) {
//         let { page = 1, limit = 10, search, isActive } = req.query;
//         page = Number(page);
//         limit = Number(limit);
//         if (search?.trim()) page = 1;
//         const offset = (page - 1) * limit;

//         const { userId: superAdminId } = req.user;

//         const whereClause = {
//             brandId: superAdminId,
//             userType: 'admin',
//         };

//         if (search?.trim()) {
//             whereClause[Op.or] = [
//                 { name: { [Op.iLike]: `%${search.trim()}%` } },
//                 { email: { [Op.iLike]: `%${search.trim()}%` } },
//             ];
//         }

//         if (isActive !== undefined) whereClause.isActive = isActive === 'true';

//         const { count, rows } = await User.findAndCountAll({
//             where: whereClause,
//             attributes: { exclude: ['password'] },
//             include: [{
//                 model: Role,
//                 as: 'roles',
//                 through: { attributes: [] },
//                 attributes: ['id', 'name', 'type'],
//                 include: [{
//                     model: Permission,
//                     as: 'permissions',
//                     include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
//                 }],
//             }],
//             order: [['createdAt', 'DESC']],
//             limit,
//             offset,
//         });

//         return {
//             totalRecords: count,
//             totalPages: Math.ceil(count / limit),
//             currentPage: page,
//             limit,
//             data: rows,
//         };
//     }

//     // ─────────────────────────────────────────────────────────────────────────
//     // GET ADMIN BY ID
//     // ─────────────────────────────────────────────────────────────────────────
//     static async getAdminById(id, req) {
//         const { userId: superAdminId } = req.user;

//         return await User.findOne({
//             where: { id, brandId: superAdminId, userType: 'admin' },
//             attributes: { exclude: ['password'] },
//             include: [{
//                 model: Role,
//                 as: 'roles',
//                 through: { attributes: [] },
//                 attributes: ['id', 'name', 'type'],
//                 include: [{
//                     model: Permission,
//                     as: 'permissions',
//                     include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
//                 }],
//             }],
//         });
//     }

//     // ─────────────────────────────────────────────────────────────────────────
//     // UPDATE ADMIN
//     // name aur isActive update kar sakte hain — email/password change nahi hoga yahan
//     // ─────────────────────────────────────────────────────────────────────────
//     static async updateAdmin(id, body, req) {
//         const { name, isActive } = body;
//         const { userId: superAdminId } = req.user;

//         const admin = await User.findOne({
//             where: { id, brandId: superAdminId, userType: 'admin' },
//         });
//         if (!admin) return { error: 'Admin not found or access denied', status: 404 };

//         const updateData = { updatedBy: superAdminId };
//         if (name !== undefined) updateData.name = name.trim();
//         if (isActive !== undefined) updateData.isActive = isActive;

//         await User.update(updateData, { where: { id } });
//         await _invalidateUserPermissionsCache(id);

//         const updated = await User.findOne({
//             where: { id },
//             attributes: { exclude: ['password'] },
//         });
//         return { data: updated };
//     }

//     // ─────────────────────────────────────────────────────────────────────────
//     // DELETE ADMIN
//     // ─────────────────────────────────────────────────────────────────────────
//     static async deleteAdmin(id, req) {
//         const { userId: superAdminId } = req.user;

//         const admin = await User.findOne({
//             where: { id, brandId: superAdminId, userType: 'admin' },
//         });
//         if (!admin) return { error: 'Admin not found or access denied', status: 404 };

//         // Pehle user_roles hatao, phir user delete karo
//         await UserRole.destroy({ where: { userId: id } });
//         await User.destroy({ where: { id } });
//         await _invalidateUserPermissionsCache(id);

//         return { data: null };
//     }

//     // ─────────────────────────────────────────────────────────────────────────
//     // ASSIGN ROLE TO ADMIN
//     // Role superadmin ki brand ka hona chahiye + target user bhi usi brand ka admin ho
//     // ─────────────────────────────────────────────────────────────────────────
//     static async assignRole(targetAdminId, roleId, req) {
//         const { userId: superAdminId } = req.user;

//         // Target user verify karo — apne brand ka admin hona chahiye
//         const admin = await User.findOne({
//             where: { id: targetAdminId, brandId: superAdminId, userType: 'admin' },
//         });
//         if (!admin) return { error: 'Admin not found or access denied', status: 404 };

//         // Role verify karo
//         const valid = await _validateRoleBelongsToSuperAdmin(roleId, superAdminId);
//         if (!valid) return { error: 'Role not found or does not belong to your brand', status: 404 };

//         const [userRole, created] = await UserRole.findOrCreate({
//             where: { userId: targetAdminId, roleId },
//             defaults: { userId: targetAdminId, roleId, assignedBy: superAdminId },
//         });

//         await _invalidateUserPermissionsCache(targetAdminId);
//         return { data: userRole, created };
//     }

//     // ─────────────────────────────────────────────────────────────────────────
//     // REVOKE ROLE FROM ADMIN
//     // ─────────────────────────────────────────────────────────────────────────
//     static async revokeRole(targetAdminId, roleId, req) {
//         const { userId: superAdminId } = req.user;

//         // Target user verify karo
//         const admin = await User.findOne({
//             where: { id: targetAdminId, brandId: superAdminId, userType: 'admin' },
//         });
//         if (!admin) return { error: 'Admin not found or access denied', status: 404 };

//         const deleted = await UserRole.destroy({
//             where: { userId: targetAdminId, roleId },
//         });
//         if (!deleted) return { error: 'Role assignment not found', status: 404 };

//         await _invalidateUserPermissionsCache(targetAdminId);
//         return { data: null };
//     }
// }