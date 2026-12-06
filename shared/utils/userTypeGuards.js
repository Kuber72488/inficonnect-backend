import { Role, Permission, UserRole, Module } from '../models/index.js';

export const RESERVED_USER_TYPES = ['ens', 'super_admin'];

// ─────────────────────────────────────────────────────────────────────────
export async function getEffectiveAllowedUserTypes(userId, moduleName, action = 'canWrite') {
    const userRoles = await UserRole.findAll({
        where: { userId },
        include: [{
            model: Role,
            as: 'role',
            include: [{
                model: Permission,
                as: 'permissions',
                include: [{ model: Module, as: 'module', attributes: ['id', 'name'] }],
            }],
        }],
    });

    let restricted = false;
    const allowedTypes = new Set();

    userRoles.forEach(ur => {
        ur.role?.permissions?.forEach(p => {
            if (p.module?.name?.toLowerCase() !== moduleName.toLowerCase()) return;
            if (!p[action]) return;

            const types = Array.isArray(p.allowedUserTypes) ? p.allowedUserTypes : [];
            if (types.length) {
                restricted = true;
                types.forEach(t => allowedTypes.add(String(t).trim().toLowerCase()));
            }
        });
    });

    return { restricted, allowedTypes: [...allowedTypes] };
}