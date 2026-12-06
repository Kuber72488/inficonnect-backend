import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Op } from 'sequelize';
import { User, UserRole, Permission, Module, Role, Store, StoreUser } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { apimessages } from '../../../../shared/helpers/message.js';
import { sendPasswordResetEmail } from '../../../../shared/utils/mailer.js';
import { createEnsNotification } from '../../../../shared/utils/ensNotification.js';

// ✅ Permissions fetch + Redis mein cache karo — brand-specific override ke saath merge karke
async function fetchAndCachePermissions(userId, brandId) {
  const userRoles = await UserRole.findAll({
    where: { userId },
    include: [{ model: Role, as: 'role' }],
  });

  const roles = await Promise.all(
    userRoles.map(async (ur) => {
      const roleId = ur.roleId;

      // ✅ Global (brandId: null) + is brand ka override — dono fetch karo
      const allPerms = await Permission.findAll({
        where: { roleId, [Op.or]: [{ brandId: null }, { brandId }] },
        include: [{ model: Module, as: 'module' }],
      });

      // ✅ Merge — global base, brand-specific override se replace
      const merged = {};
      allPerms.filter(p => p.brandId === null).forEach((p) => { merged[p.moduleId] = p; });
      allPerms.filter(p => p.brandId === brandId).forEach((p) => { merged[p.moduleId] = p; });

      // ✅ only include that module's permission which has at least one permission true
      const permissions = Object.values(merged)
        .filter((p) => p.canRead || p.canWrite || p.canUpdate || p.canDelete)
        .map((p) => ({
          permissionId: p.id,
          moduleId: p.module?.id,
          module: p.module?.name,
          canRead: p.canRead,
          canWrite: p.canWrite,
          canUpdate: p.canUpdate,
          canDelete: p.canDelete,
        }));

      return {
        roleId,
        roleName: ur.role?.name,
        permissions,
      };
    })
  );

  const redisClient = await getRedisClient();
  await redisClient.setEx(`permissions:${userId}`, 1, JSON.stringify(roles));
  return roles;
}

// ✅ Kisi bhi user + activeBrandId + store-info se accessToken JWT banata hai.
// ens/super_admin ke liye storeId/storeCode/storeIds/storeCodes payload me
// nahi jaate (unka scope pura brand/system hai, single-store fields
// meaningless hain) — sirf store-level users (staff/manager/etc.) ke liye
// ye fields add hote hain. login, refresh aur SSO — teeno yahi ek function
// use karte hain, isliye ye rule sab jagah consistently apply hota hai.
function signAccessToken({ user, activeBrandId, storeId, storeCode, storeIds, storeCodes }) {
  const tokenPayload = {
    userId: user.id,
    email: user.email,
    userType: user.userType,
    brandId: activeBrandId,
    parentId: user.parentId,
  };

  if (!['ens', 'super_admin'].includes(user.userType)) {
    tokenPayload.storeId = storeId;
    tokenPayload.storeCode = storeCode;
    tokenPayload.storeIds = storeIds;
    tokenPayload.storeCodes = storeCodes;
  }

  return jwt.sign(tokenPayload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
}

async function resolveStoreContext(user) {
  let storeslist = [];
  if (user.userType === 'super_admin') {
    storeslist = await Store.findAll({ where: { brandId: user.brandId } });
  } else if (user.userType === 'ens') {
    storeslist = await Store.findAll();
  } else {
    const userAssignments = await StoreUser.findAll({ where: { userId: user.id } });
    const assignedStoreIds = userAssignments.map(a => a.storeId);
    storeslist = await Store.findAll({
      where: { id: { [Op.in]: assignedStoreIds } }
    });
  }

  const storeIds = storeslist.map(s => s.id);
  const storeCodes = storeslist.map(s => s.storeCode);
  const storeId = storeIds[0] || null;
  const storeCode = storeCodes[0] || null;
  const activeBrandId = storeslist[0] ? storeslist[0].brandId : user.brandId;

  return { storeslist, storeIds, storeCodes, storeId, storeCode, activeBrandId };
}

// ✅ Login ke baad jo bhi session banta hai (storeslist, roles, accessToken,
// refreshToken) — wahi exact logic SSO consume ke liye bhi chahiye, isliye
// login() se nikaal ke yaha ek shared helper bana diya. Ab dono jagah se
// same function call hota hai — koi duplication/drift nahi.
async function buildSession(user) {
  const { storeslist, storeIds, storeCodes, storeId, storeCode, activeBrandId } = await resolveStoreContext(user);

  // ✅ activeBrandId pass kiya — brand-specific override sahi se apply hoga
  const roles = await fetchAndCachePermissions(user.id, activeBrandId);

  const accessToken = signAccessToken({ user, activeBrandId, storeId, storeCode, storeIds, storeCodes });

  const refreshToken = jwt.sign(
    { userId: user.id },
    process.env.JWT_SECRET + '_refresh',
    { expiresIn: '30d' }
  );

  const redisClient = await getRedisClient();
  await redisClient.setEx(`refresh:${user.id}`, 2592000, refreshToken);

  const { password: _, ...userData } = user.toJSON();
  userData.storeslist = storeslist.map(s => ({
    id: s.id,
    storeCode: s.storeCode,
    storeDetails: s.storeDetails
  }));

  return { accessToken, refreshToken, user: userData, roles };
}

export class AuthService {

  static async register({ name, email, phone, password, userType, brandId, parentId, roleId, createdBy }) {
    const existing = await User.findOne({ where: { email: email.trim().toLowerCase() } });
    if (existing) return { error: 'Email already registered', status: 409 };

    // ✅ Phone bhi unique hai DB level pe, isliye pehle hi check kar lo
    // taaki generic Sequelize unique-constraint error na aaye
    const existingPhone = await User.findOne({ where: { phone: phone.trim() } });
    if (existingPhone) return { error: 'Phone number already registered', status: 409 };

    const allowed = ['ens', 'super_admin', 'admin', 'staff'];
    if (!allowed.includes(userType)) return { error: 'Invalid userType', status: 400 };

    if (userType !== 'ens' && !roleId) {
      return { error: 'roleId is required', status: 400 };
    }

    const hash = await bcrypt.hash(password, 12);

    const user = await User.create({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      password: hash,
      userType,
      brandId: userType === 'ens' ? 1 : (brandId ? Number(brandId) : null),
      parentId: userType === 'ens' ? 1 : (parentId ? Number(parentId) : null),
      createdBy: createdBy ? Number(createdBy) : null,
      updatedBy: createdBy ? Number(createdBy) : null,
    });

    if (userType === 'super_admin') {
      await User.update(
        { brandId: user.id, parentId: createdBy ? Number(createdBy) : null },
        { where: { id: user.id } }
      );
      user.brandId = user.id;
      user.parentId = createdBy ? Number(createdBy) : null;

      // 🔔 Trigger ENS Notification for new brand onboarding
      await createEnsNotification({
        module: 'Brands',
        event: 'brand:onboarded',
        title: 'New Brand Onboarded',
        message: `Brand "${user.name}" was successfully onboarded (${user.email})`,
        data: { brandId: user.id, name: user.name, email: user.email, phone: user.phone },
        actorId: createdBy ? Number(createdBy) : null,
      });
    }

    if (userType === 'ens') {
      await User.update({ brandId: user.id, parentId: user.id }, { where: { id: user.id } });
      user.brandId = user.id;
      user.parentId = user.id;
    }

    if (roleId) {
      await UserRole.create({
        userId: user.id,
        roleId: Number(roleId),
        assignedBy: createdBy ? Number(createdBy) : null,
      });
    }

    const { password: _, ...userData } = user.toJSON();
    return { data: { ...userData, ...(userType === 'super_admin' && { brandId: user.id }), roleId: roleId || null } };
  }

  static async login({ email, password, portal }) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ where: { email: normalizedEmail } });

    if (!user) return { error: apimessages.invalidCreds, status: 401 };

    if (!user.isActive) {
      return { error: 'Your account is currently inactive. Please contact support.', status: 403 };
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return { error: apimessages.invalidCreds, status: 401 };

    // ── Portal Access Control ──────────────────────────────────────────
    if (portal) {
      const normalizedPortal = portal.trim().toLowerCase();
      if (normalizedPortal === 'ens') {
        if (user.userType !== 'ens') {
          return { error: 'Access denied. Only Platform Admins are allowed to login here.', status: 403 };
        }
      } else if (normalizedPortal === 'hqconsole') {
        if (user.userType === 'ens') {
          return { error: 'Access denied. Platform Admin accounts cannot login to Brand Console.', status: 403 };
        }
      }
    }

    const session = await buildSession(user);
    return { data: session };
  }

  // ─────────────────────────────────────────────────────────────────────
  // ✅ SSO — Admin/Brand-Listing Portal (Website 1) → Brand Dashboard (Website 2)
  //
  // Recommended "one-time opaque token" flow: Website 1 requests a
  // short-lived token here, redirects the browser with it, Website 2 (yahi
  // service) exchanges it exactly once for a real login session. Password
  // kabhi bhi involved nahi hota, aur token URL me hone ke bawajood 90s
  // baad ya ek baar use hone ke baad hamesha ke liye dead ho jaata hai.
  //
  // ⚠️ generateSsoToken YAHA koi JWT accessToken nahi banata — sirf ek
  // opaque random token banake Redis me userId store karta hai. Real
  // accessToken/refreshToken sirf consumeSsoToken() me banta hai (buildSession
  // se), taaki dono jagah exact wahi signAccessToken() rule (ens/super_admin
  // ke liye store-fields skip) consistently apply ho.
  // ─────────────────────────────────────────────────────────────────────

  // Website 1 se call hota hai (ENS-level admin, already logged in wahan).
  static async generateSsoToken({ brandId, email }) {
    if (!brandId && !email) {
      return { error: 'brandId or email is required', status: 400 };
    }

    // Target: us brand ka super_admin account (jo Brand Dashboard ka
    // primary login hai) — email diya ho to seedha usi se match karo.
    const where = email
      ? { email: email.trim().toLowerCase(), isActive: true }
      : { brandId: Number(brandId), userType: 'super_admin', isActive: true };

    const user = await User.findOne({ where });
    if (!user) return { error: 'Brand account not found', status: 404 };

    const token = crypto.randomBytes(32).toString('hex'); // opaque, JWT nahi — guessable nahi hai
    const ttlSeconds = Number(process.env.SSO_TOKEN_TTL_SECONDS) || 90;

    const redisClient = await getRedisClient();
    // ✅ TTL khud hi "expired" ka kaam karta hai — expiry check alag se
    // likhne ki zaroorat nahi, Redis se ek fixed time ke baad key gayab ho jaati hai.
    await redisClient.setEx(`sso:${token}`, ttlSeconds, JSON.stringify({ userId: user.id }));

    return { data: { token } };
  }

  // Website 2 (yahi Brand Dashboard) — redirect ke baad token consume karke session banata hai.
  static async consumeSsoToken({ token }) {
    if (!token) return { error: apimessages.missing, status: 400 };

    const redisClient = await getRedisClient();
    // ✅ getDel = atomic get + delete ek hi step me — isliye token "one-time"
    // guaranteed hai: do parallel requests aayein bhi to sirf ek ko hi
    // payload milega, dusre ko turant null (double-use race-safe).
    const raw = await redisClient.getDel(`sso:${token}`);
    if (!raw) return { error: 'Invalid or expired SSO token', status: 401 };

    const { userId } = JSON.parse(raw);
    const user = await User.findOne({ where: { id: userId, isActive: true } });
    if (!user) return { error: apimessages.notFound, status: 404 };

    const session = await buildSession(user);
    return { data: session };
  }

  static async logout(token, userId) {
    const redisClient = await getRedisClient();
    if (token) await redisClient.setEx(`blacklist:${token}`, 86400, '1');
    if (userId) await redisClient.del(`permissions:${userId}`);
  }

  static async refreshToken(refreshToken) {
    const redisClient = await getRedisClient();
    const payload = jwt.verify(refreshToken, process.env.JWT_SECRET + '_refresh');
    const stored = await redisClient.get(`refresh:${payload.userId}`);
    if (stored !== refreshToken) return { error: apimessages.invalidToken, status: 401 };

    const user = await User.findOne({ where: { id: payload.userId, isActive: true } });
    if (!user) return { error: apimessages.notFound, status: 404 };

    const { storeIds, storeCodes, storeId, storeCode, activeBrandId } = await resolveStoreContext(user);

    // ✅ refresh pe bhi permissions dobara fetch+cache karo, taaki latest brand-override reflect ho
    await fetchAndCachePermissions(user.id, activeBrandId);

    const accessToken = signAccessToken({ user, activeBrandId, storeId, storeCode, storeIds, storeCodes });
    return { data: { accessToken } };
  }

  // ─────────────────────────────────────────────────────────────────────
  // ✅ 1. CHANGE / RESET PASSWORD (LOGGED-IN USER)
  // ─────────────────────────────────────────────────────────────────────
  static async changePassword({ userId, oldPassword, newPassword, confirmPassword }) {
    if (!oldPassword || !newPassword || !confirmPassword) {
      return { error: 'oldPassword, newPassword, and confirmPassword are required', status: 400 };
    }

    if (newPassword !== confirmPassword) {
      return { error: 'New password and confirm password do not match', status: 400 };
    }

    const user = await User.findOne({ where: { id: userId, isActive: true } });
    if (!user) return { error: apimessages.notFound, status: 404 };

    const isMatch = await bcrypt.compare(oldPassword, user.password);
    if (!isMatch) {
      return { error: 'Incorrect old password', status: 400 };
    }

    const hash = await bcrypt.hash(newPassword, 12);
    await User.update({ password: hash, updatedBy: user.id }, { where: { id: user.id } });

    return { data: { message: 'Password changed successfully' } };
  }

  // ─────────────────────────────────────────────────────────────────────
  // ✅ 2. FORGOT PASSWORD — STEP 1: REQUEST 6-DIGIT OTP
  // ─────────────────────────────────────────────────────────────────────
  static async forgotPassword({ email }) {
    if (!email) {
      return { error: 'Email is required', status: 400 };
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ where: { email: normalizedEmail, isActive: true } });
    if (!user) {
      return { error: 'User with this email not found', status: 404 };
    }

    // Generate 6-digit random OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    const redisClient = await getRedisClient();
    // 10 minutes expiry (600 seconds)
    await redisClient.setEx(`forgot_otp:${normalizedEmail}`, 600, otp);
    // Clear any previous verification
    await redisClient.del(`forgot_verified:${normalizedEmail}`);

    // Send OTP via Email (Brand SMTP or Platform SMTP fallback)
    await sendPasswordResetEmail({
      to: user.email,
      otp,
      brandId: user.brandId,
      userName: user.name,
    });

    return { data: { message: 'OTP sent to your registered email' } };
  }

  // ─────────────────────────────────────────────────────────────────────
  // ✅ 2. FORGOT PASSWORD — STEP 2: VERIFY OTP
  // ─────────────────────────────────────────────────────────────────────
  static async verifyOtp({ email, otp }) {
    if (!email || !otp) {
      return { error: 'Email and OTP are required', status: 400 };
    }

    const normalizedEmail = email.trim().toLowerCase();
    const redisClient = await getRedisClient();
    const storedOtp = await redisClient.get(`forgot_otp:${normalizedEmail}`);

    if (!storedOtp) {
      return { error: 'OTP expired or not found. Please request a new OTP.', status: 400 };
    }

    if (storedOtp !== otp.toString().trim()) {
      return { error: 'Invalid OTP. Please try again.', status: 400 };
    }

    // Mark as verified in Redis for 10 minutes (600 seconds)
    await redisClient.setEx(`forgot_verified:${normalizedEmail}`, 600, 'true');

    return { data: { message: 'OTP verified successfully' } };
  }

  // ─────────────────────────────────────────────────────────────────────
  // ✅ 2. FORGOT PASSWORD — STEP 3: CREATE NEW PASSWORD
  // ─────────────────────────────────────────────────────────────────────
  static async resetPassword({ email, newPassword, confirmPassword }) {
    if (!email || !newPassword || !confirmPassword) {
      return { error: 'Email, newPassword, and confirmPassword are required', status: 400 };
    }

    if (newPassword !== confirmPassword) {
      return { error: 'New password and confirm password do not match', status: 400 };
    }

    const normalizedEmail = email.trim().toLowerCase();
    const redisClient = await getRedisClient();
    const isVerified = await redisClient.get(`forgot_verified:${normalizedEmail}`);

    if (!isVerified) {
      return { error: 'OTP verification required before resetting password', status: 400 };
    }

    const user = await User.findOne({ where: { email: normalizedEmail, isActive: true } });
    if (!user) {
      return { error: 'User not found', status: 404 };
    }

    const hash = await bcrypt.hash(newPassword, 12);
    await User.update({ password: hash, updatedBy: user.id }, { where: { id: user.id } });

    // Clean up Redis keys so OTP cannot be reused
    await redisClient.del(`forgot_otp:${normalizedEmail}`);
    await redisClient.del(`forgot_verified:${normalizedEmail}`);

    return { data: { message: 'Password reset successfully' } };
  }

  // ─────────────────────────────────────────────────────────────────────
  // GET PROFILE — Logged-in user ka profile data + Brand Name + Role Name
  // ─────────────────────────────────────────────────────────────────────
  static async getProfile(userId) {
    if (!userId) {
      return { error: 'User ID is required', status: 400 };
    }

    const user = await User.findOne({
      where: { id: userId, isActive: true },
      attributes: {
        exclude: ['password']  // Password kabhi return nahi karte
      }
    });

    if (!user) {
      return { error: 'User not found', status: 404 };
    }

    // Get brand name if brandId exists
    let brandName = null;
    if (user.brandId) {
      const brand = await User.findOne({
        where: { id: user.brandId },
        attributes: ['name']
      });
      brandName = brand?.name || null;
    }

    // Get role name if user has roleId via UserRole
    let roleName = null;
    const userRole = await UserRole.findOne({
      where: { userId },
      include: [{ model: Role, as: 'role' }]
    });
    if (userRole && userRole.role) {
      roleName = userRole.role.name;
    }

    const userData = user.toJSON();
    userData.brandName = brandName;
    userData.roleName = roleName;

    return {
      data: userData
    };
  }

  // ─────────────────────────────────────────────────────────────────────
  // UPDATE PROFILE — Logged-in user apna profile update kare (ONLY name, email, phone)
  // ─────────────────────────────────────────────────────────────────────
  static async updateProfile(userId, body) {
    if (!userId) {
      return { error: 'User ID is required', status: 400 };
    }

    const user = await User.findOne({
      where: { id: userId, isActive: true }
    });

    if (!user) {
      return { error: 'User not found', status: 404 };
    }

    // Only allow updating: name, email, phone
    // Ignore any other fields like userType, brandId, etc.
    const { name, phone, email } = body;
    const updateData = {};

    // Name update
    if (name !== undefined && name !== null) {
      if (!name.trim()) {
        return { error: 'Name cannot be empty', status: 400 };
      }
      updateData.name = name.trim();
    }

    // Email update (check uniqueness)
    if (email !== undefined && email !== null) {
      const emailTrimmed = email.trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(emailTrimmed)) {
        return { error: 'Invalid email format', status: 400 };
      }

      // Check if email already exists for another user
      const existingEmail = await User.findOne({
        where: {
          email: emailTrimmed,
          id: { [require('sequelize').Op.ne]: userId }
        }
      });

      if (existingEmail) {
        return { error: 'Email already in use', status: 409 };
      }

      updateData.email = emailTrimmed;
    }

    // Phone update (check uniqueness)
    if (phone !== undefined && phone !== null) {
      const phoneTrimmed = phone.trim();
      if (!phoneTrimmed) {
        return { error: 'Phone cannot be empty', status: 400 };
      }

      // Check if phone already exists for another user
      const existingPhone = await User.findOne({
        where: {
          phone: phoneTrimmed,
          id: { [require('sequelize').Op.ne]: userId }
        }
      });

      if (existingPhone) {
        return { error: 'Phone number already in use', status: 409 };
      }

      updateData.phone = phoneTrimmed;
    }

    if (Object.keys(updateData).length === 0) {
      return { error: 'At least one of name, email, or phone must be provided to update', status: 400 };
    }

    updateData.updatedBy = userId;

    // Update ONLY in Users table (no cascading to other tables)
    await User.update(updateData, { where: { id: userId } });

    const updated = await User.findOne({
      where: { id: userId },
      attributes: {
        exclude: ['password']
      }
    });

    // Add brandName to response
    let brandName = null;
    if (updated.brandId) {
      const brand = await User.findOne({
        where: { id: updated.brandId },
        attributes: ['name']
      });
      brandName = brand?.name || null;
    }

    // Add roleName to response
    let roleName = null;
    const userRole = await UserRole.findOne({
      where: { userId },
      include: [{ model: Role, as: 'role' }]
    });
    if (userRole && userRole.role) {
      roleName = userRole.role.name;
    }

    const updatedData = updated.toJSON();
    updatedData.brandName = brandName;
    updatedData.roleName = roleName;

    return { data: updatedData };
  }
}