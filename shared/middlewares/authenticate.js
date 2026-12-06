import jwt from 'jsonwebtoken';
import { getRedisClient } from '../utils/redisClient.js';
import { statusMaker } from '../helpers/statusMaker.js';
import { successMessage } from '../helpers/response.js';
import { apimessages } from '../helpers/message.js';
import { UserRole, Role, Permission, Module, User } from '../models/index.js';

// ✅ Redis se permissions lo, cache miss pe DB se fetch karke cache karo
async function getPermissions(userId) {
  const redisClient = await getRedisClient();
  const cached = await redisClient.get(`permissions:${userId}`);
  if (cached) return JSON.parse(cached);

  const userRoles = await UserRole.findAll({
    where: { userId },
    include: [{
      model: Role,
      as: 'role',
      include: [{
        model: Permission,
        as: 'permissions',
        include: [{ model: Module, as: 'module' }]
      }]
    }]
  });

  const roles = userRoles.map(ur => ({
    roleId: ur.roleId,
    roleName: ur.role?.name,
    permissions: ur.role?.permissions?.map(p => ({
      module: p.module?.name,
      canRead: p.canRead,
      canWrite: p.canWrite,
      canUpdate: p.canUpdate,
      canDelete: p.canDelete,
    }))
  }));

  await redisClient.setEx(`permissions:${userId}`, 5, JSON.stringify(roles));
  return roles;
}

export const authenticate = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(statusMaker.unauthorized)
      .json(successMessage(statusMaker.unauthorized, apimessages.unauthorized));

    const redisClient = await getRedisClient();
    const isBlacklisted = await redisClient.get(`blacklist:${token}`);
    if (isBlacklisted) return res.status(statusMaker.unauthorized)
      .json(successMessage(statusMaker.unauthorized, apimessages.invalidToken));

    const payload = jwt.verify(token, process.env.JWT_SECRET);

    const roles = await getPermissions(payload.userId);
    req.user = { ...payload, roles };

    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(statusMaker.unauthorized)
        .json(successMessage(statusMaker.unauthorized, apimessages.invalidToken));
    }
    next(error);
  }
};

export const authorize = (...allowedTypes) => {
  return (req, res, next) => {
    if (!allowedTypes.includes(req.user?.userType)) {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, apimessages.forbidden));
    }
    next();
  };
};

// ✅ Ab RBAC service HTTP call nahi — req.user.roles se locally check
// ⚠️ Module-name match case-insensitive hai — kyunki Module DB me kabhi
// "customers" (lowercase) bana, kabhi "Customers" (capitalized) — exact
// case-sensitive match se 403 aa jaata tha chahe permission di hui ho.
export const requirePermission = (moduleName, action) => {
  return async (req, res, next) => {
    try {
      if (req.user?.userType === 'ens' || req.user?.userType === 'super_admin') return next();

      const roles = req.user?.roles || [];
      const hasPermission = roles.some(role =>
        role.permissions?.some(p =>
          p.module?.toLowerCase() === moduleName.toLowerCase() && p[action] === true
        )
      );

      if (!hasPermission) return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, apimessages.forbidden));

      next();
    } catch {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, apimessages.forbidden));
    }
  };
};

// ─────────────────────────────────────────────────────────────────────────
// ✅ DYNAMIC USER-TYPE PERMISSION CHECK (creation jaise actions ke liye)
// Convention: Module ka naam == UserType ke naam jaisa (case-insensitive)
// ─────────────────────────────────────────────────────────────────────────
export const requirePermissionForUserType = (action) => {
  return async (req, res, next) => {
    try {
      if (req.user?.userType === 'ens' || req.user?.userType === 'super_admin') return next();

      const targetType = (req.body?.userType || req.params?.userType || req.query?.userType || '').trim();
      if (!targetType) return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));

      const roles = req.user?.roles || [];
      const hasPermission = roles.some(role =>
        role.permissions?.some(p =>
          p.module?.toLowerCase() === targetType.toLowerCase() && p[action] === true
        )
      );

      if (!hasPermission) return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, apimessages.forbidden));

      next();
    } catch {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, apimessages.forbidden));
    }
  };
};

// ─────────────────────────────────────────────────────────────────────────
// ✅ TARGET-USER BASED PERMISSION CHECK (update/delete/assign-role/revoke-role
// jaise actions ke liye — jaha sirf 'id' pata hota hai, userType nahi)
// ─────────────────────────────────────────────────────────────────────────
export const requirePermissionForTargetUser = (action) => {
  return async (req, res, next) => {
    try {
      if (req.user?.userType === 'ens' || req.user?.userType === 'super_admin') return next();

      const targetId = req.query?.id || req.body?.id || req.body?.userId;
      if (!targetId) return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));

      const targetUser = await User.findOne({ where: { id: targetId }, attributes: ['id', 'userType', 'brandId'] });
      if (!targetUser) return res.status(statusMaker.notFound)
        .json(successMessage(statusMaker.notFound, apimessages.notFound));

      if (targetUser.brandId !== req.user?.brandId) {
        return res.status(statusMaker.forbidden)
          .json(successMessage(statusMaker.forbidden, apimessages.forbidden));
      }

      const targetType = targetUser.userType;
      const roles = req.user?.roles || [];
      const hasPermission = roles.some(role =>
        role.permissions?.some(p =>
          p.module?.toLowerCase() === targetType.toLowerCase() && p[action] === true
        )
      );

      if (!hasPermission) return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, apimessages.forbidden));

      req.targetUser = targetUser;
      next();
    } catch {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, apimessages.forbidden));
    }
  };
};