import { Op } from 'sequelize';
import { sequelize, User, Role, Module, Permission, UserRole, Store, StoreUser, Customer, Catalogue, Plan, PlanOrder, ContactForm, BrandSetting, AppearanceTheme, Brand } from '../../../../shared/models/index.js';
import Integration from '../../../../shared/models/integration.js';
import { EnsNotificationService } from './notification.service.js';

export class MasterService {

  static async getBrandUsers(req) {
    let { page = 1, limit, search, isActive } = req.query;
    page = Number(page);
    limit = limit ? Number(limit) : null;
    if (search?.trim()) page = 1;

    const offset = limit ? (page - 1) * limit : 0;

    const whereClause = {
      parentId: 1,
      userType: 'super_admin'
    };

    if (isActive !== undefined) {
      whereClause.isActive = isActive === 'true';
    }

    if (search?.trim()) {
      whereClause[Op.or] = [
        { name: { [Op.iLike]: `%${search.trim()}%` } },
        { email: { [Op.iLike]: `%${search.trim()}%` } },
      ];
    }

    const queryOptions = {
      where: whereClause,
      attributes: ['id', 'name', 'email', 'phone', 'userType', 'brandId', 'parentId', 'isActive', 'createdAt'],
      order: [['createdAt', 'DESC']],
    };

    if (limit) {
      queryOptions.limit = limit;
      queryOptions.offset = offset;
    }

    const { count, rows } = await User.findAndCountAll(queryOptions);

    return {
      totalRecords: count,
      totalPages: limit ? Math.ceil(count / limit) : 1,
      currentPage: limit ? page : 1,
      limit: limit || count,
      data: rows,
    };
  }

  static async getBrandById(id, parentId) {
    const brand = await User.findOne({
      where: { id, parentId, userType: { [Op.ne]: 'ens' } },
      attributes: ['id', 'name', 'email', 'phone', 'userType', 'brandId', 'parentId', 'isActive', 'createdAt'],
      include: [
        {
          model: Role,
          as: 'roles',
          through: { attributes: [] },
          attributes: ['id', 'name', 'type', 'description', 'isActive'],
        },
      ],
    });

    if (!brand) return null;
    const plain = brand.toJSON();
    const role = plain.roles?.[0];
    if (!role) return { ...plain, permissions: [] };

    // Merge global role permissions (brandId=null) with brand-specific overrides
    const allPerms = await Permission.findAll({
      where: { roleId: role.id, [Op.or]: [{ brandId: null }, { brandId: brand.id }] },
      include: [{ model: Module, as: 'module', attributes: ['id', 'name', 'description'], where: { isActive: true }, required: false }],
    });

    const merged = {};
    allPerms.filter(p => p.brandId === null && p.module).forEach((p) => {
      merged[p.moduleId] = p;
    });
    allPerms.filter(p => p.brandId === brand.id && p.module).forEach((p) => {
      merged[p.moduleId] = p;
    });

    // All module permissions returned (even if all permissions are false)
    const permissions = Object.values(merged).map((p) => ({
      roleId: role.id,
      roleName: role.name,
      moduleId: p.moduleId,
      moduleName: p.module?.name,
      canRead: p.canRead,
      canWrite: p.canWrite,
      canUpdate: p.canUpdate,
      canDelete: p.canDelete,
    }));

    // Current plan: Most recent paid order with valid endDate (future or null for lifetime plans)
    const currentOrder = await PlanOrder.findOne({
      where: {
        brandId: brand.id,
        status: 'paid',
        [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: new Date() } }],
      },
      order: [['createdAt', 'DESC']],
    });

    let currentPlan = null;
    if (currentOrder) {
      const planDetails = await Plan.findByPk(currentOrder.planId, {
        attributes: ['id', 'name', 'slug', 'type', 'price', 'currency', 'billingCycle', 'features', 'store', 'usage'],
      });
      currentPlan = {
        planId: currentOrder.planId,
        planName: currentOrder.planName,
        planSlug: currentOrder.planSlug,
        orderId: currentOrder.id,
        razorpayOrderId: currentOrder.razorpayOrderId,
        amount: currentOrder.amount,
        currency: currentOrder.currency,
        billingCycle: currentOrder.billingCycle,
        startDate: currentOrder.startDate,
        endDate: currentOrder.endDate,
        status: currentOrder.status,
        plan: planDetails, // full plan details (features, limits, etc.) if plan still exists
      };
    }

    return { ...plain, permissions, currentPlan };
  }

  static async update(req) {
    const { id, parentId } = req.query;
    const { name, email, phone, isActive, permissions } = req.body;

    const brand = await User.findOne({
      where: { id, parentId: 1, userType: { [Op.ne]: 'ens' } },
    });
    if (!brand) return { error: 'Brand not found', status: 404 };

    if (email) {
      const normalizedEmail = email.trim().toLowerCase();
      const duplicate = await User.findOne({ where: { email: normalizedEmail, id: { [Op.ne]: id } } });
      if (duplicate) return { error: 'Email already exists', status: 409 };
    }

    if (phone) {
      const normalizedPhone = phone.trim();
      const duplicatePhone = await User.findOne({ where: { phone: normalizedPhone, id: { [Op.ne]: id } } });
      if (duplicatePhone) return { error: 'Phone number already exists', status: 409 };
    }

    const updateObj = {};
    if (name !== undefined) updateObj.name = name.trim();
    if (email !== undefined) updateObj.email = email.trim().toLowerCase();
    if (phone !== undefined) updateObj.phone = phone.trim();
    if (isActive !== undefined) updateObj.isActive = isActive;

    // ✅ SYNC: If brand isActive status changes, sync to all users in this brand
    const isActiveChanged = isActive !== undefined && isActive !== brand.isActive;

    const transaction = await User.sequelize.transaction();
    try {
      // Update brand itself
      await User.update(
        updateObj,
        { where: { id }, transaction }
      );

      // If isActive changed, sync to all users in this brand
      if (isActiveChanged) {
        await User.update(
          { isActive },
          { where: { brandId: brand.id }, transaction }
        );
      }

      await transaction.commit();

      // ✅ Invalidate Redis cache for affected users if isActive changed
      if (isActiveChanged) {
        try {
          const { getRedisClient } = await import('../../../../shared/utils/redisClient.js');
          const redisClient = await getRedisClient();
          const affectedUsers = await User.findAll({
            where: { brandId: brand.id },
            attributes: ['id'],
          });
          for (const user of affectedUsers) {
            await redisClient.del(`permissions:${user.id}`);
          }
        } catch (err) {
          // Redis invalidation failure shouldn't block the update
        }
      }
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    // Permissions update — no new role created, only brand-specific permission overrides saved
    if (Array.isArray(permissions) && permissions.length > 0) {
      const userRole = await UserRole.findOne({ where: { userId: brand.id } });
      if (!userRole) {
        return { error: 'No role assigned to this brand — cannot update permissions', status: 404 };
      }

      const roleId = userRole.roleId; // shared role — never changes

      for (const perm of permissions) {
        const { moduleId, canRead, canWrite, canUpdate, canDelete } = perm;
        if (!moduleId) continue;

        // Create/update brand-specific override row only — global role row unchanged
        const [permRow, created] = await Permission.findOrCreate({
          where: { roleId, moduleId, brandId: brand.id },
          defaults: {
            canRead: !!canRead, canWrite: !!canWrite, canUpdate: !!canUpdate, canDelete: !!canDelete,
          },
        });

        if (!created) {
          await permRow.update({
            canRead: !!canRead, canWrite: !!canWrite, canUpdate: !!canUpdate, canDelete: !!canDelete,
          });
        }
      }

      // ✅ FIX: Invalidate Manager Service Redis cache after permission update
      try {
        const { getRedisClient } = await import('../../../../shared/utils/redisClient.js');
        const redisClient = await getRedisClient();
        const keysToDelete = await redisClient.keys(`mgr:roles:*:${brand.id}:*`);
        const keysToDelete2 = await redisClient.keys(`mgr:roles:all:${brand.id}:*`);
        const allKeys = [...new Set([...keysToDelete, ...keysToDelete2])];
        if (allKeys.length > 0) await redisClient.del(allKeys);
      } catch (err) {
        // Redis invalidation failure shouldn't block the update
      }
    }

    const updatedData = await MasterService.getBrandById(id, parentId);

    // 🔔 Trigger ENS Notification
    if (isActive !== undefined && isActive !== brand.isActive) {
      await EnsNotificationService.createNotification({
        module: 'Brands',
        event: 'brand:status_changed',
        title: 'Brand Status Changed',
        message: `Brand "${brand.name}" was ${isActive ? 'activated' : 'deactivated'}`,
        data: { brandId: brand.id, name: brand.name, isActive },
        actorId: req.user?.userId || null,
        actorEmail: req.user?.email || null,
      });
    } else {
      const changes = [];
      if (name && name !== brand.name) changes.push(`Name: ${brand.name} → ${name}`);
      if (email && email !== brand.email) changes.push(`Email: ${brand.email} → ${email}`);
      if (phone && phone !== brand.phone) changes.push(`Phone: ${brand.phone} → ${phone}`);
      if (isActive !== undefined && isActive !== brand.isActive) changes.push(`Status: ${brand.isActive ? 'Active' : 'Inactive'} → ${isActive ? 'Active' : 'Inactive'}`);

      const changesSummary = changes.length > 0 ? changes.join(' | ') : 'Details updated';

      await EnsNotificationService.createNotification({
        module: 'Brands',
        event: 'brand:updated',
        title: `Brand Updated: ${name || brand.name}`,
        message: `Brand "${name || brand.name}" has been updated.\n\nChanges:\n${changesSummary}\n\nUpdated by: ${req.user?.email || 'System'}`,
        data: {
          brandId: brand.id,
          name: name || brand.name,
          email: email || brand.email,
          phone: phone || brand.phone,
          isActive: isActive !== undefined ? isActive : brand.isActive,
          changes: changesSummary
        },
        actorId: req.user?.userId || null,
        actorEmail: req.user?.email || null,
      });
    }

    return { data: updatedData };
  }

  static async deleted(id) {
    const brand = await User.findOne({
      where: { id, parentId: 1, userType: { [Op.ne]: 'ens' } },
    });
    if (!brand) return { error: 'Brand not found', status: 404 };

    // Validation: Only deactivated brands can be deleted
    if (brand.isActive === true) {
      return {
        error: 'Cannot delete an active brand. The brand must be marked as Inactive and saved before deletion.',
        status: 400
      };
    }

    // Get database connection from sequelize instance on User model
    const sequelizeInstance = User.sequelize;
    const transaction = await sequelizeInstance.transaction();
    try {
      const brandId = brand.id;

      // 1. Delete all permissions override for this brand
      await Permission.destroy({ where: { brandId }, transaction });

      // 1b. Delete all roles owned by this brand — and anything that still
      // references them (their permissions, and any UserRole assignment).
      // "roles.brandId" has no DB-level cascade to "users", so leaving these
      // behind is exactly what causes the delete to fail with
      // "roles_brandId_fkey" once we try to remove the brand's user row below.
      const brandRoles = await Role.findAll({ where: { brandId }, attributes: ['id'], transaction });
      const roleIds = brandRoles.map(r => r.id);
      if (roleIds.length) {
        await Permission.destroy({ where: { roleId: { [Op.in]: roleIds } }, transaction });
        await UserRole.destroy({ where: { roleId: { [Op.in]: roleIds } }, transaction });
        await Role.destroy({ where: { id: { [Op.in]: roleIds } }, transaction });
      }

      // 1c. Delete every other table with a real (DB-enforced) belongsTo(User,
      // { foreignKey: 'brandId' }) association — same class of bug as the
      // roles one above: leaving a row behind here throws the identical
      // "violates foreign key constraint ..._brandId_fkey" once we delete
      // the brand's own user row.
      await BrandSetting.destroy({ where: { brandId }, transaction });
      await AppearanceTheme.destroy({ where: { brandId }, transaction });

      // NOTE: billing_transactions and ens_pdf_brand_pushes are deliberately
      // NOT deleted here — financial/audit history must survive brand
      // deletion. Their "brandId" FK constraint is dropped by migration
      // 20260901000001-cascade-delete-brand-data.js instead, so the row (and
      // its original brandId value) stays intact, just no longer enforced
      // against "users".

      // 2. Delete all store users and stores
      await StoreUser.destroy({ where: { brandId }, transaction });
      await Store.destroy({ where: { brandId }, transaction });

      // 3. Delete all integrations
      await Integration.destroy({ where: { brandId }, transaction });

      // 4. Delete all customers and catalogues
      await Customer.destroy({ where: { brandId }, transaction });
      await Catalogue.destroy({ where: { brandId }, transaction });

      // 5. Delete all other users of this brand (and their roles)
      const brandUsers = await User.findAll({ where: { brandId }, attributes: ['id'], transaction });
      const userIds = brandUsers.map(u => u.id);

      await UserRole.destroy({ where: { userId: { [Op.in]: userIds } }, transaction });
      await User.destroy({ where: { brandId }, transaction });

      // 6. Delete the brand creator user record itself
      await UserRole.destroy({ where: { userId: brandId }, transaction });
      await User.destroy({ where: { id: brandId }, transaction });

      await transaction.commit();

      // 🔔 Trigger ENS Notification
      await EnsNotificationService.createNotification({
        module: 'Brands',
        event: 'brand:deleted',
        title: 'Brand Deleted',
        message: `Brand "${brand.name}" was permanently deleted`,
        data: { brandId: brand.id, name: brand.name },
      });

      return { data: null };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  static async getStoresByBrand(brandId, currentUser) {
    try {
      const brand = await User.findOne({
        where: { id: brandId, parentId: 1, userType: { [Op.ne]: 'ens' } }
      });
      if (!brand) return { error: 'Brand not found', status: 404 };

      // ENS (brandId=1) can access all brands, others can only access their own
      const isEns = Number(currentUser?.brandId) === 1 || currentUser?.userType === 'ens';
      if (!isEns && Number(currentUser?.brandId) !== Number(brandId)) {
        return { error: 'Access denied', status: 403 };
      }

      const stores = await Store.findAll({
        where: { brandId },
        order: [['createdAt', 'DESC']]
      });

      const storeIds = stores.map(s => s.id);
      let assignments = [];

      if (storeIds.length > 0) {
        assignments = await StoreUser.findAll({
          where: { storeId: { [Op.in]: storeIds } }
        });
      }

      const results = stores.map(store => {
        const storeJson = store.toJSON();
        storeJson.assignedUsers = assignments
          .filter(a => a.storeId === store.id)
          .map(a => ({
            userId: a.userId,
            userName: a.userName,
            userEmail: a.userEmail,
            userType: a.userType,
            assignedBy: a.assignedBy,
            assignedByEmail: a.assignedByEmail,
            createdAt: a.createdAt
          }));
        return storeJson;
      });

      return { data: results };
    } catch (error) {
      return {
        error: 'Failed to load stores. Please try again.',
        status: 500,
        retryable: true
      };
    }
  }

  static async getStoreUsers(storeId, currentUser) {
    try {
      const store = await Store.findOne({ where: { id: storeId } });
      if (!store) return { error: 'Store not found', status: 404 };

      // ENS (brandId=1) can access all stores, others can only access their own brand's stores
      const isEns = Number(currentUser?.brandId) === 1 || currentUser?.userType === 'ens';
      if (!isEns && Number(currentUser?.brandId) !== Number(store.brandId)) {
        return { error: 'Access denied', status: 403 };
      }

      const assignments = await StoreUser.findAll({
        where: { storeId },
        order: [['createdAt', 'DESC']]
      });

      const assigneeIds = assignments.map(a => a.userId).filter(Boolean);
      const assignerIds = assignments.map(a => a.assignedBy).filter(Boolean);

      const assigneesFromDb = await User.findAll({
        where: { id: { [Op.in]: assigneeIds } },
        attributes: ['id', 'name', 'email', 'phone', 'userType', 'createdBy']
      });

      const creatorIds = assigneesFromDb.map(u => u.createdBy).filter(Boolean);

      const allUserIdsToFetch = [...new Set([...assignerIds, ...creatorIds])];
      const auditUsers = await User.findAll({
        where: { id: { [Op.in]: allUserIdsToFetch } },
        attributes: ['id', 'name', 'email', 'phone', 'userType']
      });

      const assigneeMap = new Map(assigneesFromDb.map(u => [u.id, u]));
      const auditUserMap = new Map(auditUsers.map(u => [u.id, u]));

      const storeName = store.storeDetails?.name || store.storeDetails?.storeName || '';

      const results = assignments.map(a => {
        const assigneeObj = assigneeMap.get(a.userId);
        const assignerObj = a.assignedBy ? auditUserMap.get(a.assignedBy) : null;
        const creatorObj = assigneeObj?.createdBy ? auditUserMap.get(assigneeObj.createdBy) : null;

        return {
          id: a.id,
          storeId: a.storeId,
          storeCode: a.storeCode,
          storeName: storeName,
          userId: a.userId,
          userName: a.userName,
          userEmail: a.userEmail,
          userType: a.userType,
          brandId: a.brandId,
          parentId: a.parentId,
          createdAt: a.createdAt,
          updatedAt: a.updatedAt,
          assignedBy: assignerObj ? {
            id: assignerObj.id,
            name: assignerObj.name,
            email: assignerObj.email,
            phone: assignerObj.phone,
            userType: assignerObj.userType
          } : null,
          createdBy: creatorObj ? {
            id: creatorObj.id,
            name: creatorObj.name,
            email: creatorObj.email,
            phone: creatorObj.phone,
            userType: creatorObj.userType
          } : null
        };
      });

      return { data: results };
    } catch (error) {
      return {
        error: 'Failed to load store users. Please try again.',
        status: 500,
        retryable: true
      };
    }
  }

  static async getStoreById(storeId, currentUser) {
    try {
      const store = await Store.findOne({
        where: { id: storeId },
        include: [
          {
            model: User,
            as: 'creator',
            attributes: ['id', 'name', 'email', 'phone', 'userType']
          },
          {
            model: User,
            as: 'updater',
            attributes: ['id', 'name', 'email', 'phone', 'userType']
          }
        ]
      });

      if (!store) {
        return { error: 'Store not found', status: 404 };
      }

      // ENS (brandId=1) can access all stores, others can only access their own brand's stores
      const isEns = Number(currentUser?.brandId) === 1 || currentUser?.userType === 'ens';
      if (!isEns && Number(store.brandId) !== Number(currentUser?.brandId)) {
        return { error: 'Unauthorized to view this store', status: 403 };
      }

      let creatorDetails = null;
      if (store.creator) {
        creatorDetails = {
          id: store.creator.id,
          name: store.creator.name,
          email: store.creator.email,
          phone: store.creator.phone,
          userType: store.creator.userType
        };
      } else {
        const fallbackUserId = store.brandId;
        if (fallbackUserId) {
          const fallbackUser = await User.findOne({
            where: { id: fallbackUserId },
            attributes: ['id', 'name', 'email', 'phone', 'userType']
          });
          if (fallbackUser) {
            creatorDetails = {
              id: fallbackUser.id,
              name: fallbackUser.name,
              email: fallbackUser.email,
              phone: fallbackUser.phone,
              userType: fallbackUser.userType
            };
          }
        }
      }

      let updaterDetails = null;
      if (store.updater) {
        updaterDetails = {
          id: store.updater.id,
          name: store.updater.name,
          email: store.updater.email,
          phone: store.updater.phone,
          userType: store.updater.userType
        };
      } else if (store.updatedBy) {
        const fallbackUser = await User.findOne({
          where: { id: store.updatedBy },
          attributes: ['id', 'name', 'email', 'phone', 'userType']
        });
        if (fallbackUser) {
          updaterDetails = {
            id: fallbackUser.id,
            name: fallbackUser.name,
            email: fallbackUser.email,
            phone: fallbackUser.phone,
            userType: fallbackUser.userType
          };
        }
      }

      const storeData = store.toJSON();
      delete storeData.creator;
      delete storeData.updater;

      return {
        data: {
          ...storeData,
          createdBy: creatorDetails,
          updatedBy: updaterDetails
        }
      };
    } catch (error) {
      return {
        error: 'Failed to load store details. Please try again.',
        status: 500,
        retryable: true
      };
    }
  }

  static async getDashboardSummary(req) {
    let { dateRange, startDate, endDate, brandId } = req?.query || {};
    const brandFilter = brandId ? { brandId: Number(brandId) } : {};
    const now = new Date();

    // ── 1. Date Range Validation & Resolution ───────────────────────────────────
    const normalizedRange = (dateRange || '').trim().toLowerCase();
    const validRanges = ['all-time', 'alltime', '1-day', '1day', '1-week', '1week', '1-month', '1month', 'custom'];

    if (normalizedRange && !validRanges.includes(normalizedRange)) {
      return {
        error: "Invalid dateRange. Allowed values: 'all-time', '1-day', '1-week', '1-month', 'custom'",
        status: 400,
      };
    }

    let from = null;
    let to = null;
    let resolvedLabel = 'all-time';

    const utcYear = now.getUTCFullYear();
    const utcMonth = now.getUTCMonth();
    const utcDate = now.getUTCDate();

    if (normalizedRange === '1-day' || normalizedRange === '1day') {
      resolvedLabel = '1-day';
      // Start of current UTC day to end of current UTC day
      from = new Date(Date.UTC(utcYear, utcMonth, utcDate, 0, 0, 0, 0));
      to = new Date(Date.UTC(utcYear, utcMonth, utcDate, 23, 59, 59, 999));
    } else if (normalizedRange === '1-week' || normalizedRange === '1week') {
      resolvedLabel = '1-week';
      // Exactly 7 calendar days including today (today minus 6 days)
      from = new Date(Date.UTC(utcYear, utcMonth, utcDate - 6, 0, 0, 0, 0));
      to = new Date(Date.UTC(utcYear, utcMonth, utcDate, 23, 59, 59, 999));
    } else if (normalizedRange === '1-month' || normalizedRange === '1month') {
      resolvedLabel = '1-month';
      // Exactly 30 calendar days including today (today minus 29 days)
      from = new Date(Date.UTC(utcYear, utcMonth, utcDate - 29, 0, 0, 0, 0));
      to = new Date(Date.UTC(utcYear, utcMonth, utcDate, 23, 59, 59, 999));
    } else if (normalizedRange === 'custom' || startDate || endDate) {
      resolvedLabel = 'custom';
      if (!startDate || !endDate) {
        return {
          error: "Both 'startDate' and 'endDate' are required for custom dateRange (e.g. ?dateRange=custom&startDate=2026-08-01&endDate=2026-08-14)",
          status: 400,
        };
      }

      from = new Date(startDate.includes('T') ? startDate : `${startDate}T00:00:00.000Z`);
      to = new Date(endDate.includes('T') ? endDate : `${endDate}T23:59:59.999Z`);

      if (isNaN(from.getTime()) || isNaN(to.getTime())) {
        return {
          error: "Invalid date format for 'startDate' or 'endDate'. Use valid ISO / YYYY-MM-DD format",
          status: 400,
        };
      }

      if (from.getTime() > to.getTime()) {
        return {
          error: "'startDate' cannot be greater than 'endDate'",
          status: 400,
        };
      }
    } else {
      resolvedLabel = 'all-time';
    }

    let dateFilter = {};
    if (from && to) {
      dateFilter[Op.gte] = from;
      dateFilter[Op.lte] = to;
    }

    const hasDateFilter = Boolean(from && to);
    const createdAtFilter = hasDateFilter ? { createdAt: dateFilter } : {};

    // ── Resolve Brand User (if brandId is provided) ───────────────────────────
    let selectedBrandUser = null;
    let demoBrandFilter = brandFilter;

    if (brandId) {
      selectedBrandUser = await User.findOne({
        where: { id: Number(brandId), parentId: 1, userType: { [Op.ne]: 'ens' } },
        attributes: ['id', 'name', 'email', 'phone'],
      });
      if (selectedBrandUser) {
        demoBrandFilter = {
          [Op.or]: [
            { brandId: Number(brandId) },
            { companyName: { [Op.iLike]: selectedBrandUser.name.trim() } },
          ],
        };
      }
    }

    // ── 2. Parallel Metrics Execution (Database-Level Counts & Sum) ───────────
    const [
      totalBrands,
      activeBrands,
      totalRoles,
      totalModules,
      totalDemoRequests,
      last30DaysDemoRequests,
      totalPlansPurchased,
      activePlanOrders,
      totalPaidRevenueRaw,
    ] = await Promise.all([
      // Total Brands (all active, no date filter — show all brands in system)
      User.count({ where: { userType: 'super_admin'} }),
      // Active Brands (all active, no date filter — show all active brands)
      User.count({ where: { userType: 'super_admin', isActive: true } }),
      // Roles created in date range — FILTERED
      Role.count({ where: { brandId: 1, ...createdAtFilter } }),
      // Modules created in date range — FILTERED
      Module.count({ where: { ...createdAtFilter } }),
      // Filtered Demo Requests count — BRAND-AWARE + DATE-FILTERED
      ContactForm.count({ where: { ...createdAtFilter, ...demoBrandFilter } }),
      // Reference last 30 days count — BRAND-AWARE when brandId provided
      ContactForm.count({
        where: {
          ...demoBrandFilter,
          createdAt: { [Op.gte]: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
        },
      }),
      // Filtered Paid Plan Orders count — FILTERED by date range
      PlanOrder.count({ where: { status: 'paid', ...createdAtFilter, ...brandFilter } }),
      // Number of UNIQUE plans that are running right now (several brands on
      // the same plan count once). An order is running when it is paid, not
      // cancelled/superseded (deactivatedAt null) and not expired.
      // Not date-filtered — "active" means active today.
      PlanOrder.count({
        distinct: true,
        col: 'planId',
        where: {
          status: 'paid',
          deactivatedAt: null,
          [Op.or]: [{ endDate: null }, { endDate: { [Op.gt]: new Date() } }],
          ...brandFilter,
        },
      }),
      // Total Revenue — FILTERED by date range
      PlanOrder.sum('amount', { where: { status: 'paid', ...createdAtFilter, ...brandFilter } }),
    ]);

    const totalRevenue = Math.round((Number(totalPaidRevenueRaw || 0) + Number.EPSILON) * 100) / 100;
    const averageOrderValue = totalPlansPurchased > 0
      ? Math.round(((totalRevenue / totalPlansPurchased) + Number.EPSILON) * 100) / 100
      : 0;

    // ── 3. Fetch Recent List Data — BRAND-WISE FILTERED ───────────────────────
    // Only these two lists filter by brandId; rest of page stays global.
    const recentDemoRequests = await ContactForm.findAll({
      where: { ...createdAtFilter, ...demoBrandFilter },
      attributes: [
        'id', 'name', 'email', 'contactNumber', 'companyName',
        'reason', 'notes', 'brandId', 'contacted', 'internalNotes', 'createdAt'
      ],
      order: [['createdAt', 'DESC']],
      limit: hasDateFilter ? 50 : 10,
    });

    const planPurchases = await PlanOrder.findAll({
      where: { status: 'paid', ...createdAtFilter, ...brandFilter },
      attributes: [
        'id', 'brandId', 'planId', 'planName', 'planSlug',
        'amount', 'currency', 'billingCycle', 'startDate', 'endDate',
        'status', 'deactivatedAt', 'createdAt'
      ],
      order: [['createdAt', 'DESC']],
      limit: hasDateFilter ? 50 : 20,
    });

    // Fetch brand details for each plan purchase and demo request in the recent lists
    const uniqueBrandIds = [
      ...new Set([
        ...planPurchases.map((p) => p.brandId),
        ...recentDemoRequests.map((d) => d.brandId),
      ].filter(Boolean)),
    ];
    const brandUsers = uniqueBrandIds.length > 0
      ? await User.findAll({
        where: { id: { [Op.in]: uniqueBrandIds } },
        attributes: ['id', 'name', 'email', 'phone'],
      })
      : [];
    const brandMap = Object.fromEntries(brandUsers.map((u) => [u.id, u]));

    // planStatus uses the same rule as activePurchasedPlans:
    //   deactivated → replaced by a newer plan or cancelled (deactivatedAt set)
    //   expired     → endDate has passed
    //   active      → running right now
    const nowTs = Date.now();
    const planPurchasesWithBrand = planPurchases.map((p) => {
      let planStatus = 'active';
      if (p.deactivatedAt) planStatus = 'deactivated';
      else if (p.endDate && new Date(p.endDate).getTime() <= nowTs) planStatus = 'expired';

      return {
        ...p.toJSON(),
        isActive: planStatus === 'active',
        planStatus,
        brand: brandMap[p.brandId] || null,
      };
    });

    const recentDemoRequestsWithBrand = recentDemoRequests.map((d) => {
      let brand = null;
      if (d.brandId && brandMap[d.brandId]) {
        brand = brandMap[d.brandId];
      } else if (selectedBrandUser && d.companyName && d.companyName.trim().toLowerCase() === selectedBrandUser.name.trim().toLowerCase()) {
        brand = {
          id: selectedBrandUser.id,
          name: selectedBrandUser.name,
          email: selectedBrandUser.email,
          phone: selectedBrandUser.phone,
        };
      }
      return {
        ...d.toJSON(),
        brand,
      };
    });

    // ── 4. Generate Chart / Graph Data Using Database Aggregation (Unrestricted by LIMIT) ──
    const [demoRequestsChartData, planOrdersChartData] = await Promise.all([
      ContactForm.findAll({
        where: { ...createdAtFilter, ...demoBrandFilter },
        attributes: [
          [sequelize.fn('TO_CHAR', sequelize.col('createdAt'), 'YYYY-MM-DD'), 'date'],
          [sequelize.fn('COUNT', sequelize.col('id')), 'count'],
        ],
        group: [sequelize.fn('TO_CHAR', sequelize.col('createdAt'), 'YYYY-MM-DD')],
        order: [[sequelize.fn('TO_CHAR', sequelize.col('createdAt'), 'YYYY-MM-DD'), 'ASC']],
        raw: true,
      }),
      PlanOrder.findAll({
        where: { status: 'paid', ...createdAtFilter, ...brandFilter },
        attributes: [
          [sequelize.fn('TO_CHAR', sequelize.col('createdAt'), 'YYYY-MM-DD'), 'date'],
          [sequelize.fn('COUNT', sequelize.col('id')), 'count'],
          [sequelize.fn('SUM', sequelize.col('amount')), 'amount'],
        ],
        group: [sequelize.fn('TO_CHAR', sequelize.col('createdAt'), 'YYYY-MM-DD')],
        order: [[sequelize.fn('TO_CHAR', sequelize.col('createdAt'), 'YYYY-MM-DD'), 'ASC']],
        raw: true,
      }),
    ]);

    const demoChartMap = new Map();
    for (const item of demoRequestsChartData) {
      if (item.date) demoChartMap.set(item.date, Number(item.count || 0));
    }

    const purchaseChartMap = new Map();
    for (const item of planOrdersChartData) {
      if (item.date) {
        purchaseChartMap.set(item.date, {
          count: Number(item.count || 0),
          amount: Math.round((Number(item.amount || 0) + Number.EPSILON) * 100) / 100,
        });
      }
    }

    const allChartDates = [...new Set([...demoChartMap.keys(), ...purchaseChartMap.keys()])].sort();

    const chartDemoRequests = allChartDates.map((date) => ({
      date,
      count: demoChartMap.get(date) || 0,
    }));

    const chartPlanPurchases = allChartDates.map((date) => {
      const p = purchaseChartMap.get(date) || { count: 0, amount: 0 };
      return {
        date,
        count: p.count,
        amount: p.amount,
      };
    });

    const chartRevenue = allChartDates.map((date) => {
      const p = purchaseChartMap.get(date) || { count: 0, amount: 0 };
      return {
        date,
        amount: p.amount,
      };
    });

    // ── 5. Dynamic Plan Performance Analytics (Unrestricted by LIMIT) ───────────
    const [allDbPlans, planPurchasesAggregated] = await Promise.all([
      Plan.findAll({
        attributes: ['id', 'name', 'slug', 'price', 'billingCycle'],
        order: [['id', 'ASC']],
      }),
      PlanOrder.findAll({
        where: { status: 'paid', ...createdAtFilter, ...brandFilter },
        attributes: [
          'planId',
          [sequelize.fn('COUNT', sequelize.col('id')), 'purchaseCount'],
          [sequelize.fn('SUM', sequelize.col('amount')), 'revenue'],
          // Name/slug snapshot saved on the order — used when the plan was deleted
          [sequelize.fn('MAX', sequelize.col('planName')), 'planName'],
          [sequelize.fn('MAX', sequelize.col('planSlug')), 'planSlug'],
        ],
        group: ['planId'],
        raw: true,
      }),
    ]);

    const planAggregationMap = new Map();

    // Initialize all existing database plans with 0 count
    for (const dp of allDbPlans) {
      planAggregationMap.set(dp.id, {
        planId: dp.id,
        planName: dp.name,
        planSlug: dp.slug,
        isDeleted: false,
        purchaseCount: 0,
        revenue: 0,
      });
    }

    // Accumulate from complete database aggregation query (Grouped strictly by planId)
    for (const agg of planPurchasesAggregated) {
      const count = Number(agg.purchaseCount || 0);
      const rev = Math.round((Number(agg.revenue || 0) + Number.EPSILON) * 100) / 100;

      if (agg.planId !== null && agg.planId !== undefined) {
        const pid = Number(agg.planId);
        if (!planAggregationMap.has(pid)) {
          // In case a plan was purchased historically but deleted from Plan table
          planAggregationMap.set(pid, {
            planId: pid,
            planName: agg.planName || `Plan ${pid}`,
            planSlug: agg.planSlug || `plan-${pid}`,
            isDeleted: true,
            purchaseCount: count,
            revenue: rev,
          });
        } else {
          const planStat = planAggregationMap.get(pid);
          planStat.purchaseCount += count;
          planStat.revenue = Math.round((planStat.revenue + rev + Number.EPSILON) * 100) / 100;
        }
      } else {
        // Handle orders where planId is null to guarantee totalRevenue & totalPaidOrders parity
        const nullKey = 'unassigned';
        if (!planAggregationMap.has(nullKey)) {
          planAggregationMap.set(nullKey, {
            planId: null,
            planName: 'Custom / Unassigned Plan',
            planSlug: 'unassigned',
            isDeleted: true,
            purchaseCount: count,
            revenue: rev,
          });
        } else {
          const planStat = planAggregationMap.get(nullKey);
          planStat.purchaseCount += count;
          planStat.revenue = Math.round((planStat.revenue + rev + Number.EPSILON) * 100) / 100;
        }
      }
    }

    const totalValidPurchases = totalPlansPurchased;

    // Build plan summary array with percentages
    const dynamicPlansList = Array.from(planAggregationMap.values()).map((p) => {
      const roundedRevenue = Math.round((p.revenue + Number.EPSILON) * 100) / 100;
      const purchasePercentage = totalValidPurchases > 0
        ? Math.round(((p.purchaseCount / totalValidPurchases) * 100 + Number.EPSILON) * 100) / 100
        : 0;
      const revenuePercentage = totalRevenue > 0
        ? Math.round(((roundedRevenue / totalRevenue) * 100 + Number.EPSILON) * 100) / 100
        : 0;

      return {
        planId: p.planId,
        planName: p.planName,
        planSlug: p.planSlug,
        isDeleted: p.isDeleted,
        purchaseCount: p.purchaseCount,
        revenue: roundedRevenue,
        purchasePercentage,
        revenuePercentage,
      };
    });

    // Plans with at least 1 purchase (for ranking). Deleted plans are left out
    // of the rankings; they still appear in `plans` with isDeleted: true.
    const activePurchasedPlans = dynamicPlansList
      .filter((p) => p.purchaseCount > 0 && !p.isDeleted)
      .sort((a, b) => b.purchaseCount - a.purchaseCount || b.revenue - a.revenue);

    // Dynamic Best Selling Plans (Highest purchaseCount)
    let bestSellingPlans = [];
    if (activePurchasedPlans.length > 0) {
      const maxCount = activePurchasedPlans[0].purchaseCount;
      bestSellingPlans = activePurchasedPlans.filter((p) => p.purchaseCount === maxCount);
    }

    // Dynamic Least Selling Plans (Lowest purchaseCount among plans with >= 1 purchase)
    let leastSellingPlans = [];
    if (activePurchasedPlans.length > 0) {
      const minCount = activePurchasedPlans[activePurchasedPlans.length - 1].purchaseCount;
      leastSellingPlans = activePurchasedPlans.filter((p) => p.purchaseCount === minCount);
    }

    // Dynamic Moderate Selling Plans (Middle-ranked plans)
    let moderateSellingPlans = [];
    if (activePurchasedPlans.length >= 3) {
      const len = activePurchasedPlans.length;
      if (len % 2 === 1) {
        // Odd count (e.g. 3, 5, 7) -> Exact 1 middle plan
        const midIdx = Math.floor(len / 2);
        moderateSellingPlans = [activePurchasedPlans[midIdx]];
      } else {
        // Even count (e.g. 4, 6) -> Middle two plans
        const midIdx1 = len / 2 - 1;
        const midIdx2 = len / 2;
        moderateSellingPlans = [activePurchasedPlans[midIdx1], activePurchasedPlans[midIdx2]];
      }
    }

    // Dynamic Highest Revenue Plans (Highest total paid revenue)
    const revenueRankedPlans = [...activePurchasedPlans].sort((a, b) => b.revenue - a.revenue);
    let highestRevenuePlans = [];
    if (revenueRankedPlans.length > 0) {
      const maxRev = revenueRankedPlans[0].revenue;
      highestRevenuePlans = revenueRankedPlans.filter((p) => p.revenue === maxRev);
    }

    // Split into plans that exist in the plans table and deleted plans that
    // still have historical orders. `plans` lists only existing plans so it
    // matches summary.totalPlans; deleted ones go to `deletedPlans`.
    const sortByPerformance = (a, b) => b.purchaseCount - a.purchaseCount || b.revenue - a.revenue;
    const existingPlans = dynamicPlansList.filter((p) => !p.isDeleted).sort(sortByPerformance);
    const deletedPlans = dynamicPlansList.filter((p) => p.isDeleted && p.purchaseCount > 0).sort(sortByPerformance);

    // Charts show deleted plans as one combined slice, so the slices still
    // add up to 100% of totalPlansPurchased / totalRevenue.
    const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
    const deletedCount = deletedPlans.reduce((s, p) => s + p.purchaseCount, 0);
    const deletedRevenue = round2(deletedPlans.reduce((s, p) => s + p.revenue, 0));
    const deletedBucket = deletedPlans.length > 0
      ? {
        planId: null,
        planName: 'Deleted plans',
        planSlug: 'deleted-plans',
        isDeleted: true,
        purchaseCount: deletedCount,
        revenue: deletedRevenue,
        purchasePercentage: totalValidPurchases > 0 ? round2((deletedCount / totalValidPurchases) * 100) : 0,
        revenuePercentage: totalRevenue > 0 ? round2((deletedRevenue / totalRevenue) * 100) : 0,
      }
      : null;
    const chartPlans = deletedBucket ? [...existingPlans, deletedBucket] : existingPlans;

    // Plan Distribution (for Volume Pie/Donut charts)
    const planDistribution = chartPlans
      .filter((p) => p.purchaseCount > 0)
      .map((p) => ({
        planId: p.planId,
        planName: p.planName,
        planSlug: p.planSlug,
        purchaseCount: p.purchaseCount,
        percentage: p.purchasePercentage,
      }));

    // Plan Revenue Distribution (for Revenue Pie/Donut charts)
    const planRevenueDistribution = chartPlans
      .filter((p) => p.revenue > 0)
      .map((p) => ({
        planId: p.planId,
        planName: p.planName,
        planSlug: p.planSlug,
        revenue: p.revenue,
        percentage: p.revenuePercentage,
      }));

    const planPerformance = {
      summary: {
        // Based on the plans table only; deleted plans that still have
        // historical orders are reported separately.
        totalPlans: allDbPlans.length,
        plansWithPurchases: activePurchasedPlans.length,
        plansWithoutPurchases: existingPlans.filter((p) => p.purchaseCount === 0).length,
        deletedPlansWithPurchases: deletedPlans.length,
      },
      bestSellingPlans,
      moderateSellingPlans,
      leastSellingPlans,
      highestRevenuePlans,
      plans: existingPlans,
      deletedPlans,
      planDistribution,
      planRevenueDistribution,
    };

    // ── 6. Final Clean & Backward-Compatible Response Structure ───────────────
    return {
      dateRange: resolvedLabel,
      ...(brandId ? { brandId: Number(brandId) } : {}),
      overview: {
        totalBrands,
        activeBrands,
        totalRoles,
        totalModules,
      },
      demoRequests: {
        total: totalDemoRequests,
        list: recentDemoRequestsWithBrand,
      },
      planUsage: {
        activePurchasedPlans: activePlanOrders,
        totalPlansPurchased,   // paid orders in the selected range (totalRevenue is their sum)
        totalRevenue,
        averageOrderValue,
        purchases: planPurchasesWithBrand,
      },
      planPerformance,
      charts: {
        demoRequests: chartDemoRequests,
        planPurchases: chartPlanPurchases,
        revenue: chartRevenue,
      },
    };
  }
}