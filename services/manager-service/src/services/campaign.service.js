import { Op } from 'sequelize';
import { v4 as uuidv4 } from 'uuid';
import cron from 'node-cron';
import {
  sequelize, Campaign, Catalogue, Store, User, StoreUser,
  CampaignCatalogue, CampaignStore, CampaignCustomer, Customer, CatalogueProduct,
  CatalogueStore, Product, ProductVariant
} from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';
import { getMicrositeUrl } from '../../../../shared/utils/mailer.js';

const CACHE_TTL = 10; // 5 minutes

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────
function toISTString(date) {
  if (!date) return null;
  const d = new Date(date);
  const tzOffset = 5.5 * 60 * 60 * 1000;
  const localTime = new Date(d.getTime() + tzOffset);
  return localTime.toISOString().slice(0, -1) + '+05:30';
}

function calculateScheduledStatus(startDate, endDate) {
  if (!startDate || !endDate) return null;
  const now = new Date();
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (now < start) return 'scheduled';
  if (now >= start && now <= end) return 'live';
  return 'ended';
}

function formatCampaignObject(campaign) {
  if (!campaign) return null;
  const obj = typeof campaign.toJSON === 'function' ? campaign.toJSON() : { ...campaign };

  // Format sendAfter structured object
  if (obj.sendAfterValue && obj.sendAfterUnit) {
    obj.sendAfter = { value: Number(obj.sendAfterValue), unit: obj.sendAfterUnit };
  } else {
    obj.sendAfter = null;
  }
  delete obj.sendAfterValue;
  delete obj.sendAfterUnit;

  // Remove redundant catalogueId (catalogues[] array is the source of truth)
  delete obj.catalogueId;

  // Format catalogues — full details
  if (Array.isArray(obj.catalogues)) {
    obj.catalogues = obj.catalogues.map(c => ({
      id: c.id,
      name: c.name,
      shareToken: c.shareToken || null,
      isActive: c.isActive,
      createdBy: c.creator || c.createdBy || null,
      createdAt: c.createdAt ? toISTString(c.createdAt) : null,
      updatedAt: c.updatedAt ? toISTString(c.updatedAt) : null,
    }));
  }

  // Format stores — full details
  if (Array.isArray(obj.stores)) {
    obj.stores = obj.stores.map(s => ({
      id: s.id,
      storeCode: s.storeCode,
      storeEmail: s.storeEmail || null,
      storePhone: s.storePhone || null,
      brandId: s.brandId || null,
      parentId: s.parentId || null,
      storeDetails: s.storeDetails || null,
      staffDetails: s.staffDetails || [],
      isActive: s.isActive,
      createdBy: s.createdBy || null,
      updatedBy: s.updatedBy || null,
      createdAt: s.createdAt ? toISTString(s.createdAt) : null,
      updatedAt: s.updatedAt ? toISTString(s.updatedAt) : null,
    }));
  }

  // Format customers
  if (Array.isArray(obj.campaignCustomers)) {
    obj.customers = obj.campaignCustomers.map(cc => {
      const cust = cc.customer || {};
      return { id: cust.id, name: cust.name, phone: cust.phone, email: cust.email };
    });
    delete obj.campaignCustomers;
  }

  if (obj.startDate) obj.startDate = toISTString(obj.startDate);
  if (obj.endDate) obj.endDate = toISTString(obj.endDate);
  if (obj.lastSentAt) obj.lastSentAt = toISTString(obj.lastSentAt);
  if (obj.createdAt) obj.createdAt = toISTString(obj.createdAt);
  if (obj.updatedAt) obj.updatedAt = toISTString(obj.updatedAt);

  return obj;
}

async function getAssignedStoreIds(userId) {
  const assignments = await StoreUser.findAll({ where: { userId } });
  return [...new Set(assignments.map(a => Number(a.storeId)).filter(Boolean))];
}

async function getAccessibleStoreIds(req) {
  const userType = req.user?.userType;
  const brandId = req.user?.brandId;
  const currentUserId = req.user?.userId || req.user?.id;

  if (userType === 'super_admin' || userType === 'ens') {
    if (!brandId) return [];
    const stores = await Store.findAll({
      where: { brandId },
      attributes: ['id'],
      raw: true,
    });
    return stores.map(s => Number(s.id));
  }

  return getAssignedStoreIds(currentUserId);
}

async function getFullCataloguesForCampaign(catalogueIds, brandId) {
  if (!Array.isArray(catalogueIds) || catalogueIds.length === 0) return [];

  const catalogues = await Catalogue.findAll({
    where: { id: { [Op.in]: catalogueIds }, brandId },
    include: [
      {
        model: CatalogueStore,
        as: 'assignedStores',
        attributes: ['id', 'storeId', 'brandId', 'createdBy', 'createdAt'],
        required: false,
        include: [
          {
            model: Store,
            as: 'store',
            attributes: ['id', 'storeCode', 'storeDetails'],
            required: false,
          },
          {
            model: User,
            as: 'assignedBy',
            attributes: ['id', 'name', 'email', 'phone', 'userType'],
            required: false,
          },
        ],
      },
      {
        model: User,
        as: 'updater',
        attributes: ['id', 'name', 'email', 'phone', 'userType'],
        required: false,
      },
      {
        model: Customer,
        as: 'customer',
        attributes: ['id', 'name', 'phone', 'email', 'address'],
        required: false,
      },
      {
        model: User,
        as: 'creator',
        attributes: ['id', 'name', 'email', 'phone', 'userType'],
        required: false,
      },
      {
        model: User,
        as: 'sharer',
        attributes: ['id', 'name', 'email', 'phone', 'userType'],
        required: false,
      },
      {
        model: Store,
        as: 'store',
        required: false,
      },
      {
        model: CatalogueProduct,
        as: 'products',
        required: false,
        include: [
          {
            model: Product,
            as: 'product',
            attributes: ['id', ['product_id', 'productId'], 'title', 'image', 'status'],
            required: false,
          },
          {
            model: ProductVariant,
            as: 'variant',
            attributes: ['id', ['variant_id', 'variantId'], 'title', 'price', 'mrp', 'image', 'images', 'sku'],
            required: false,
          },
        ],
        order: [['sortOrder', 'ASC']],
      },
    ],
  });

  return catalogues.map((cat) => {
    const catJson = cat.toJSON();

    let assignedStoresFormatted = [];
    if (Array.isArray(catJson.assignedStores)) {
      assignedStoresFormatted = catJson.assignedStores.map((asItem) => ({
        id: asItem.id,
        storeId: asItem.storeId,
        store: asItem.store || null,
        assignedBy: asItem.assignedBy || null,
        createdAt: asItem.createdAt ? toISTString(asItem.createdAt) : null,
      }));
    }

    let productsFormatted = [];
    if (Array.isArray(catJson.products)) {
      productsFormatted = catJson.products.map((item) => {
        const productObj = item.product || null;
        const variantObj = item.variant || null;
        return {
          catalogueProductId: item.id,
          product: productObj
            ? {
              id: productObj.id,
              productId: productObj.productId || productObj.product_id || null,
              title: productObj.title || null,
              image: productObj.image || null,
              status: productObj.status || null,
              variant: variantObj
                ? {
                  id: variantObj.id,
                  title: variantObj.title || null,
                  price: variantObj.price || null,
                  mrp: variantObj.mrp || null,
                  image: variantObj.image || null,
                  images: Array.isArray(variantObj.images) ? variantObj.images : [],
                  sku: variantObj.sku || null,
                }
                : null,
            }
            : null,
          note: item.note ?? null,
          sortOrder: item.sortOrder ?? 0,
        };
      });
    }

    const createdByObj = catJson.creator || (typeof catJson.createdBy === 'object' ? catJson.createdBy : null) || catJson.createdBy;

    return {
      id: catJson.id,
      name: catJson.name,
      customerId: catJson.customerId || null,
      brandId: catJson.brandId,
      storeId: catJson.storeId || null,
      // ⚠️ shareToken EXCLUDED as per requirement!
      sharedAt: catJson.sharedAt ? toISTString(catJson.sharedAt) : null,
      isActive: catJson.isActive,
      note: catJson.note || null,
      createdBy: createdByObj,
      updatedBy: catJson.updatedBy || null,
      sharedBy: catJson.sharedBy || null,
      shareTokenExpiresAt: catJson.shareTokenExpiresAt ? toISTString(catJson.shareTokenExpiresAt) : null,
      shareTokenNeverExpires: catJson.shareTokenNeverExpires ?? true,
      createdAt: catJson.createdAt ? toISTString(catJson.createdAt) : null,
      updatedAt: catJson.updatedAt ? toISTString(catJson.updatedAt) : null,
      assignedStores: assignedStoresFormatted,
      updater: catJson.updater || null,
      customer: catJson.customer || null,
      sharer: catJson.sharer || null,
      store: catJson.store || null,
      products: productsFormatted,
    };
  });
}

async function _invalidateCampaignCache(brandId, campaignId = null) {
  try {
    const redisClient = await getRedisClient();
    const keysList = await redisClient.keys(`mgr:campaigns:brand:${brandId}:*`);
    let keys = [...keysList];
    if (campaignId) {
      const single = await redisClient.keys(`mgr:campaigns:id:${campaignId}:*`);
      keys = [...keys, ...single];
    }
    if (keys.length) await redisClient.del(keys);
  } catch (err) {
    console.error('[Redis Cache Invalidation Error]', err);
  }
}

// Standard campaign include for fetching
function campaignIncludes(withCustomers = false) {
  const includes = [
    {
      model: Catalogue,
      as: 'catalogues',
      attributes: [
        'id', 'name', 'shareToken', 'isActive',
        'createdBy', 'updatedBy', 'createdAt', 'updatedAt',
      ],
      through: { attributes: [] },
      include: [
        { model: User, as: 'creator', attributes: ['id', 'name', 'email', 'phone', 'userType'] },
      ],
    },
    {
      model: Store,
      as: 'stores',
      attributes: [
        'id', 'storeCode', 'storeEmail', 'storePhone',
        'brandId', 'parentId', 'storeDetails', 'staffDetails',
        'isActive', 'createdBy', 'updatedBy', 'createdAt', 'updatedAt',
      ],
      through: { attributes: [] },
    },
    { model: User, as: 'creator', attributes: ['id', 'name', 'email', 'phone', 'userType'] },
  ];
  if (withCustomers) {
    includes.push({
      model: CampaignCustomer,
      as: 'campaignCustomers',
      include: [{ model: Customer, as: 'customer', attributes: ['id', 'name', 'phone', 'email'] }],
    });
  }
  return includes;
}

// ─────────────────────────────────────────────────────────────────────────────
// CAMPAIGN SERVICE
// ─────────────────────────────────────────────────────────────────────────────
export class CampaignService {

  // ───────────────────────────────────────────────────────────────────────────
  // SUPER ADMIN: CREATE CAMPAIGN
  // POST /addCampaign
  // ───────────────────────────────────────────────────────────────────────────
  static async create(body, req) {
    const { brandId } = req.user;
    const currentUserId = req.user.userId || req.user.id;
    const isSuperAdmin = req.user.userType === 'super_admin' || req.user.userType === 'ens';

    if (!isSuperAdmin) {
      return { error: 'Access denied: Only super_admin or ens can create campaigns', status: 403 };
    }

    const { campaignName, catalogueId, catalogueIds, storeId, storeIds } = body || {};

    // 1. Validate campaignName
    if (!campaignName || typeof campaignName !== 'string' || !campaignName.trim()) {
      return { error: 'campaignName is required and must be a non-empty string', status: 400 };
    }
    if (campaignName.trim().length > 150) {
      return { error: 'campaignName cannot exceed 150 characters', status: 400 };
    }
    const existingName = await Campaign.findOne({
      where: { brandId, campaignName: campaignName.trim(), isActive: true },
    });
    if (existingName) {
      return { error: 'A campaign with this name already exists in your brand', status: 400 };
    }

    // 2. Validate catalogueIds
    let rawCatalogueIds = [];
    if (Array.isArray(catalogueIds) && catalogueIds.length > 0) {
      rawCatalogueIds = catalogueIds;
    } else if (catalogueId) {
      rawCatalogueIds = [catalogueId];
    }
    const targetCatalogueIds = [...new Set(rawCatalogueIds.map(id => Number(id)).filter(Boolean))];
    if (targetCatalogueIds.length === 0) {
      return { error: 'At least one catalogueId or catalogueIds is required', status: 400 };
    }
    const catalogues = await Catalogue.findAll({ where: { id: { [Op.in]: targetCatalogueIds }, brandId } });
    if (catalogues.length !== targetCatalogueIds.length) {
      return { error: 'One or more catalogues not found or do not belong to your brand', status: 404 };
    }

    // 3. Validate storeIds
    let rawStoreIds = [];
    if (Array.isArray(storeIds) && storeIds.length > 0) {
      rawStoreIds = storeIds;
    } else if (storeId) {
      rawStoreIds = [storeId];
    }
    const targetStoreIds = [...new Set(rawStoreIds.map(id => Number(id)).filter(Boolean))];
    // storeIds are optional — stores can be assigned later via assignStores API
    if (targetStoreIds.length > 0) {
      const stores = await Store.findAll({ where: { id: { [Op.in]: targetStoreIds }, brandId } });
      if (stores.length !== targetStoreIds.length) {
        return { error: 'One or more stores not found or do not belong to your brand', status: 404 };
      }
    }

    // 4. Transactional Creation
    const transaction = await sequelize.transaction();
    try {
      const campaign = await Campaign.create({
        campaignName: campaignName.trim(),
        catalogueId: targetCatalogueIds[0],
        brandId,
        sendType: null,
        startDate: null,
        endDate: null,
        status: 'draft',
        isActive: true,
        createdBy: currentUserId,
        updatedBy: currentUserId,
      }, { transaction });

      // CampaignCatalogue bulk insert
      const catalogueMappings = targetCatalogueIds.map(cId => ({
        campaignId: campaign.id, catalogueId: cId, brandId,
      }));
      await CampaignCatalogue.bulkCreate(catalogueMappings, { transaction, ignoreDuplicates: true });

      // CampaignStore bulk insert (only if storeIds provided)
      if (targetStoreIds.length > 0) {
        const storeMappings = targetStoreIds.map(sId => ({
          campaignId: campaign.id, storeId: sId, brandId, assignedBy: currentUserId,
        }));
        await CampaignStore.bulkCreate(storeMappings, { transaction, ignoreDuplicates: true });
      }

      await transaction.commit();
      await _invalidateCampaignCache(brandId);

      const created = await Campaign.findOne({
        where: { id: campaign.id },
        include: campaignIncludes(false),
      });

      return { data: formatCampaignObject(created) };
    } catch (err) {
      await transaction.rollback();
      console.error('[Create Campaign Error]', err);
      throw err;
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SUPER ADMIN: UPDATE CAMPAIGN
  // PUT /updateCampaign/:id
  // Supports:
  //   campaignName         → rename
  //   catalogueIds         → REPLACE all catalogues (full overwrite)
  //   addCatalogueIds      → ADD specific catalogues (keep existing)
  //   removeCatalogueIds   → REMOVE specific catalogues (keep rest)
  //   storeIds             → REPLACE all stores (full overwrite)
  //   addStoreIds          → ADD specific stores (keep existing)
  //   removeStoreIds       → REMOVE specific stores (keep rest)
  // ───────────────────────────────────────────────────────────────────────────
  static async update(id, body, req) {
    const { brandId } = req.user;
    const currentUserId = req.user.userId || req.user.id;
    const isSuperAdmin = req.user.userType === 'super_admin' || req.user.userType === 'ens';

    if (!isSuperAdmin) {
      return { error: 'Access denied: Only super_admin can update campaigns', status: 403 };
    }

    const campaign = await Campaign.findOne({ where: { id: Number(id), brandId, isActive: true } });
    if (!campaign) return { error: 'Campaign not found', status: 404 };

    const {
      campaignName,
      catalogueId,
      // Full replace
      catalogueIds,
      storeId,
      storeIds,
      // Granular add
      addCatalogueIds,
      addStoreIds,
      // Granular remove
      removeCatalogueIds,
      removeStoreIds,
    } = body || {};

    const updateData = { updatedBy: currentUserId };

    if (body?.status && ['draft', 'scheduled', 'live', 'ended'].includes(body.status)) {
      updateData.status = body.status;
      if (body.status === 'ended') {
        updateData.endDate = new Date();
      }
    }

    // ── campaignName ──────────────────────────────────────────────────────────
    if (campaignName !== undefined) {
      if (typeof campaignName !== 'string' || !campaignName.trim()) {
        return { error: 'campaignName must be a non-empty string', status: 400 };
      }
      if (campaignName.trim().length > 150) {
        return { error: 'campaignName cannot exceed 150 characters', status: 400 };
      }
      if (campaignName.trim() !== campaign.campaignName) {
        const dup = await Campaign.findOne({
          where: { brandId, campaignName: campaignName.trim(), isActive: true, id: { [Op.ne]: campaign.id } },
        });
        if (dup) return { error: 'A campaign with this name already exists in your brand', status: 400 };
        updateData.campaignName = campaignName.trim();
      }
    }

    // ── Catalogue: validate ids helper ───────────────────────────────────────
    const validateCatalogues = async (ids) => {
      const clean = [...new Set(ids.map(c => Number(c)).filter(Boolean))];
      if (clean.length === 0) return { error: 'Invalid catalogue IDs provided', status: 400 };
      const found = await Catalogue.findAll({ where: { id: { [Op.in]: clean }, brandId } });
      if (found.length !== clean.length) {
        return { error: 'One or more catalogues not found or do not belong to your brand', status: 404 };
      }
      return { ids: clean };
    };

    // ── Store: validate ids helper ────────────────────────────────────────────
    const validateStores = async (ids) => {
      const clean = [...new Set(ids.map(s => Number(s)).filter(Boolean))];
      if (clean.length === 0) return { error: 'Invalid store IDs provided', status: 400 };
      const found = await Store.findAll({ where: { id: { [Op.in]: clean }, brandId } });
      if (found.length !== clean.length) {
        return { error: 'One or more stores not found or do not belong to your brand', status: 404 };
      }
      return { ids: clean };
    };

    // ── Validate all catalogue inputs before transaction ──────────────────────
    let replaceCatalogueIds = null;
    let toAddCatalogueIds = null;
    let toRemoveCatalogueIds = null;

    // Full replace (catalogueIds or catalogueId)
    if (Array.isArray(catalogueIds) && catalogueIds.length > 0) {
      const v = await validateCatalogues(catalogueIds);
      if (v.error) return v;
      if (v.ids.length === 0) return { error: 'At least one catalogue is required', status: 400 };
      replaceCatalogueIds = v.ids;
    } else if (catalogueId !== undefined) {
      const v = await validateCatalogues([catalogueId]);
      if (v.error) return v;
      replaceCatalogueIds = v.ids;
    }

    // Granular add
    if (Array.isArray(addCatalogueIds) && addCatalogueIds.length > 0) {
      const v = await validateCatalogues(addCatalogueIds);
      if (v.error) return v;
      toAddCatalogueIds = v.ids;
    }

    // Granular remove
    if (Array.isArray(removeCatalogueIds) && removeCatalogueIds.length > 0) {
      toRemoveCatalogueIds = [...new Set(removeCatalogueIds.map(c => Number(c)).filter(Boolean))];
    }

    // ── Validate all store inputs before transaction ───────────────────────────
    let replaceStoreIds = null;
    let toAddStoreIds = null;
    let toRemoveStoreIds = null;

    // Full replace (storeIds or storeId)
    if (Array.isArray(storeIds) && storeIds.length > 0) {
      const v = await validateStores(storeIds);
      if (v.error) return v;
      if (v.ids.length === 0) return { error: 'At least one store is required', status: 400 };
      replaceStoreIds = v.ids;
    } else if (storeId !== undefined) {
      const v = await validateStores([storeId]);
      if (v.error) return v;
      replaceStoreIds = v.ids;
    }

    // Granular add
    if (Array.isArray(addStoreIds) && addStoreIds.length > 0) {
      const v = await validateStores(addStoreIds);
      if (v.error) return v;
      toAddStoreIds = v.ids;
    }

    // Granular remove
    if (Array.isArray(removeStoreIds) && removeStoreIds.length > 0) {
      toRemoveStoreIds = [...new Set(removeStoreIds.map(s => Number(s)).filter(Boolean))];
    }

    // ── Transaction ───────────────────────────────────────────────────────────
    const transaction = await sequelize.transaction();
    try {
      await campaign.update(updateData, { transaction });

      // Catalogue: full replace takes priority over granular
      if (replaceCatalogueIds !== null) {
        await CampaignCatalogue.destroy({ where: { campaignId: campaign.id }, transaction });
        await CampaignCatalogue.bulkCreate(
          replaceCatalogueIds.map(cId => ({ campaignId: campaign.id, catalogueId: cId, brandId })),
          { transaction, ignoreDuplicates: true }
        );
      } else {
        // Granular remove first, then add
        if (toRemoveCatalogueIds && toRemoveCatalogueIds.length > 0) {
          await CampaignCatalogue.destroy({
            where: { campaignId: campaign.id, catalogueId: { [Op.in]: toRemoveCatalogueIds } },
            transaction,
          });
        }
        if (toAddCatalogueIds && toAddCatalogueIds.length > 0) {
          await CampaignCatalogue.bulkCreate(
            toAddCatalogueIds.map(cId => ({ campaignId: campaign.id, catalogueId: cId, brandId })),
            { transaction, ignoreDuplicates: true }
          );
        }
      }

      // Store: full replace takes priority over granular
      if (replaceStoreIds !== null) {
        await CampaignStore.destroy({ where: { campaignId: campaign.id }, transaction });
        await CampaignStore.bulkCreate(
          replaceStoreIds.map(sId => ({ campaignId: campaign.id, storeId: sId, brandId, assignedBy: currentUserId })),
          { transaction, ignoreDuplicates: true }
        );
      } else {
        // Granular remove first, then add
        if (toRemoveStoreIds && toRemoveStoreIds.length > 0) {
          await CampaignStore.destroy({
            where: { campaignId: campaign.id, storeId: { [Op.in]: toRemoveStoreIds } },
            transaction,
          });
        }
        if (toAddStoreIds && toAddStoreIds.length > 0) {
          await CampaignStore.bulkCreate(
            toAddStoreIds.map(sId => ({ campaignId: campaign.id, storeId: sId, brandId, assignedBy: currentUserId })),
            { transaction, ignoreDuplicates: true }
          );
        }
      }

      await transaction.commit();
      await _invalidateCampaignCache(brandId, campaign.id);

      const updated = await Campaign.findOne({
        where: { id: campaign.id },
        include: campaignIncludes(false),
      });

      return { data: formatCampaignObject(updated) };
    } catch (err) {
      if (!transaction.finished) await transaction.rollback();
      console.error('[Update Campaign Error]', err);
      throw err;
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SUPER ADMIN: DELETE CAMPAIGN (Hard Delete for non-live campaigns)
  // DELETE /deleteCampaign/:id
  // ───────────────────────────────────────────────────────────────────────────
  static async delete(id, req) {
    const { brandId } = req.user;
    const isSuperAdmin = req.user.userType === 'super_admin' || req.user.userType === 'ens';

    if (!isSuperAdmin) {
      return { error: 'Access denied: Only super_admin or ens can delete campaigns', status: 403 };
    }

    const campaign = await Campaign.findOne({ where: { id: Number(id), brandId } });
    if (!campaign) return { error: 'Campaign not found', status: 404 };

    if (campaign.status === 'live') {
      return { error: 'Live campaigns cannot be deleted. Please wait for the campaign to end or change its status first.', status: 400 };
    }

    const transaction = await sequelize.transaction();
    try {
      // Hard delete associated mappings
      await CampaignCatalogue.destroy({ where: { campaignId: campaign.id }, transaction });
      await CampaignStore.destroy({ where: { campaignId: campaign.id }, transaction });
      await CampaignCustomer.destroy({ where: { campaignId: campaign.id }, transaction });

      // Hard delete campaign record
      await campaign.destroy({ transaction });

      await transaction.commit();
      await _invalidateCampaignCache(brandId, campaign.id);
      return { data: { id: campaign.id, message: 'Campaign deleted successfully' } };
    } catch (err) {
      if (!transaction.finished) await transaction.rollback();
      console.error('[Delete Campaign Error]', err);
      throw err;
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SUPER ADMIN: ASSIGN STORES
  // POST /assignStores/:id
  // ───────────────────────────────────────────────────────────────────────────
  static async assignStores(id, body, req) {
    const { brandId } = req.user;
    const currentUserId = req.user.userId || req.user.id;
    const isSuperAdmin = req.user.userType === 'super_admin' || req.user.userType === 'ens';

    if (!isSuperAdmin) {
      return { error: 'Access denied: Only super_admin or ens can assign stores', status: 403 };
    }

    const campaign = await Campaign.findOne({ where: { id: Number(id), brandId, isActive: true } });
    if (!campaign) return { error: 'Campaign not found', status: 404 };

    const { storeIds = [] } = body || {};
    const targetStoreIds = [...new Set(storeIds.map(s => Number(s)).filter(Boolean))];
    if (targetStoreIds.length === 0) return { error: 'storeIds array is required', status: 400 };

    const stores = await Store.findAll({ where: { id: { [Op.in]: targetStoreIds }, brandId } });
    if (stores.length !== targetStoreIds.length) {
      return { error: 'One or more stores not found or do not belong to your brand', status: 404 };
    }

    await CampaignStore.bulkCreate(
      targetStoreIds.map(sId => ({ campaignId: campaign.id, storeId: sId, brandId, assignedBy: currentUserId })),
      { ignoreDuplicates: true }
    );

    await _invalidateCampaignCache(brandId, campaign.id);
    return { data: { message: `${targetStoreIds.length} store(s) assigned to campaign` } };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SUPER ADMIN: UNASSIGN STORES (Bulk)
  // DELETE /unassignStores/:id
  // Body: { "storeIds": [2, 3, 4] }
  // ───────────────────────────────────────────────────────────────────────────
  static async unassignStores(id, body, req) {
    const { brandId } = req.user;
    const isSuperAdmin = req.user.userType === 'super_admin' || req.user.userType === 'ens';

    if (!isSuperAdmin) {
      return { error: 'Access denied: Only super_admin or ens can unassign stores', status: 403 };
    }

    const campaign = await Campaign.findOne({ where: { id: Number(id), brandId, isActive: true } });
    if (!campaign) return { error: 'Campaign not found', status: 404 };

    const { storeIds = [] } = body || {};
    const targetStoreIds = [...new Set(storeIds.map(s => Number(s)).filter(Boolean))];
    if (targetStoreIds.length === 0) {
      return { error: 'storeIds array is required and must contain at least one store ID', status: 400 };
    }

    const deletedCount = await CampaignStore.destroy({
      where: {
        campaignId: campaign.id,
        storeId: { [Op.in]: targetStoreIds },
      },
    });

    await _invalidateCampaignCache(brandId, campaign.id);
    return {
      data: {
        message: `${deletedCount} store(s) unassigned from campaign`,
        requestedCount: targetStoreIds.length,
        unassignedCount: deletedCount,
      },
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SUPER ADMIN: GET ALL CAMPAIGNS
  // GET /getAllCampaigns
  // ───────────────────────────────────────────────────────────────────────────
  static async getAll(req) {
    let { page = 1, limit = 10, search, status } = req.query || {};
    page = Math.max(1, Number(page) || 1);
    limit = Math.max(1, Number(limit) || 10);
    const offset = (page - 1) * limit;

    const { brandId } = req.user;
    const isSuperAdmin = req.user.userType === 'super_admin' || req.user.userType === 'ens';
    if (!isSuperAdmin) {
      return { error: 'Access denied: Use /store/getCampaigns for store-level access', status: 403 };
    }

    const searchKeyword = typeof search === 'string' ? search.trim() : '';
    const cacheKey = `mgr:campaigns:brand:${brandId}:all:${page}:${limit}:${searchKeyword}:${status || ''}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const whereClause = { brandId, isActive: true };
    if (searchKeyword) whereClause.campaignName = { [Op.iLike]: `%${searchKeyword}%` };
    if (status && ['draft', 'scheduled', 'live', 'ended'].includes(status)) whereClause.status = status;

    const { count, rows } = await Campaign.findAndCountAll({
      where: whereClause,
      include: campaignIncludes(true),
      order: [['createdAt', 'DESC']],
      distinct: true,
      limit,
      offset,
    });

    const campaignIds = rows.map(r => r.id);
    const campaignStoreRecords = campaignIds.length > 0
      ? await CampaignStore.findAll({
          where: { campaignId: { [Op.in]: campaignIds } },
          attributes: ['campaignId', 'assignedBy'],
          raw: true,
        })
      : [];
    const assignedByUserIds = [...new Set(campaignStoreRecords.map(cs => cs.assignedBy).filter(Boolean))];
    const assignedByUsers = assignedByUserIds.length > 0
      ? await User.findAll({
          where: { id: { [Op.in]: assignedByUserIds } },
          attributes: ['id', 'name', 'email', 'phone', 'userType'],
          raw: true,
        })
      : [];
    const userMap = Object.fromEntries(assignedByUsers.map(u => [u.id, u]));
    const assignedByMap = {};
    for (const cs of campaignStoreRecords) {
      if (cs.assignedBy && userMap[cs.assignedBy]) {
        assignedByMap[cs.campaignId] = userMap[cs.assignedBy];
      }
    }

    const formattedData = rows.map(r => {
      const obj = formatCampaignObject(r);

      const lightCatalogues = Array.isArray(obj.catalogues)
        ? obj.catalogues.map(c => ({ id: c.id, name: c.name }))
        : [];

      const lightStores = Array.isArray(obj.stores)
        ? obj.stores.map(s => ({
            id: s.id,
            storeCode: s.storeCode,
            name: s.storeDetails?.name || null,
          }))
        : [];

      const customerCount = Array.isArray(obj.customers) ? obj.customers.length : 0;
      const assignedByObj = assignedByMap[r.id] || null;

      return {
        id: obj.id,
        campaignName: obj.campaignName,
        brandId: obj.brandId,
        sendType: obj.sendType,
        startDate: obj.startDate,
        endDate: obj.endDate,
        status: obj.status,
        isActive: obj.isActive,
        createdBy: obj.createdBy,
        updatedBy: obj.updatedBy,
        lastSentAt: obj.lastSentAt,
        createdAt: obj.createdAt,
        updatedAt: obj.updatedAt,
        sendAfter: obj.sendAfter,
        catalogueCount: lightCatalogues.length,
        storeCount: lightStores.length,
        customerCount: customerCount,
        catalogues: lightCatalogues,
        stores: lightStores,
        creator: obj.creator || null,
        assignedBy: assignedByObj,
      };
    });

    const result = {
      totalRecords: count,
      totalPages: Math.ceil(count / limit),
      currentPage: page,
      limit,
      data: formattedData,
    };

    await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(result));
    return result;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SUPER ADMIN: GET CAMPAIGN BY ID
  // GET /getCampaignById/:id
  // ───────────────────────────────────────────────────────────────────────────
  static async getById(id, req) {
    const { brandId } = req.user;
    const isSuperAdmin = req.user.userType === 'super_admin' || req.user.userType === 'ens';
    if (!isSuperAdmin) {
      return { error: 'Access denied: Use /store/getCampaignById for store-level access', status: 403 };
    }

    const cacheKey = `mgr:campaigns:id:${id}:brand:${brandId}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const campaign = await Campaign.findOne({
      where: { id: Number(id), brandId, isActive: true },
      include: campaignIncludes(true),
    });
    if (!campaign) return { error: 'Campaign not found', status: 404 };

    const formatted = formatCampaignObject(campaign);

    // Populate full catalogue details without shareToken
    const catIds = (formatted.catalogues || []).map(c => c.id).filter(Boolean);
    if (catIds.length > 0) {
      formatted.catalogues = await getFullCataloguesForCampaign(catIds, brandId);
    } else {
      formatted.catalogues = [];
    }
    formatted.catalogueCount = formatted.catalogues.length;
    formatted.customerCount = Array.isArray(formatted.customers) ? formatted.customers.length : 0;

    await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify({ data: formatted }));
    return { data: formatted };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STORE USER: GET ASSIGNED CAMPAIGNS
  // GET /store/getCampaigns
  // ───────────────────────────────────────────────────────────────────────────
  static async getStoreAll(req) {
    let { page = 1, limit = 10, search, status, storeId } = req.query || {};

    if (!storeId || isNaN(Number(storeId))) {
      return { error: 'storeId is required as a valid number in query parameters', status: 400 };
    }

    page = Math.max(1, Number(page) || 1);
    limit = Math.max(1, Number(limit) || 10);
    const offset = (page - 1) * limit;

    const { brandId } = req.user;
    const currentUserId = req.user.userId || req.user.id;

    const userStoreIds = await getAccessibleStoreIds(req);
    const targetStoreId = Number(storeId);

    // Verify requesting user (super_admin, ens, store_user, etc.) has access to this storeId
    if (!userStoreIds.includes(targetStoreId)) {
      return { totalRecords: 0, totalPages: 0, currentPage: page, limit, data: [] };
    }

    // Campaigns assigned specifically to requested storeId via CampaignStore
    const assignedCampaignIds = await CampaignStore.findAll({
      where: { storeId: targetStoreId },
      attributes: ['campaignId'],
      raw: true,
    });
    const campaignIds = [...new Set(assignedCampaignIds.map(r => r.campaignId))];
    if (campaignIds.length === 0) {
      return { totalRecords: 0, totalPages: 0, currentPage: page, limit, data: [] };
    }

    const whereClause = { id: { [Op.in]: campaignIds }, brandId, isActive: true };
    const searchKeyword = typeof search === 'string' ? search.trim() : '';
    if (searchKeyword) whereClause.campaignName = { [Op.iLike]: `%${searchKeyword}%` };
    if (status && ['draft', 'scheduled', 'live', 'ended'].includes(status)) whereClause.status = status;

    const { count, rows } = await Campaign.findAndCountAll({
      where: whereClause,
      include: campaignIncludes(true),
      order: [['createdAt', 'DESC']],
      distinct: true,
      limit,
      offset,
    });

    // Fetch assignedBy user details for these campaigns
    const campaignStoreRecords = await CampaignStore.findAll({
      where: { campaignId: { [Op.in]: campaignIds } },
      attributes: ['campaignId', 'assignedBy'],
      raw: true,
    });
    const assignedByUserIds = [...new Set(campaignStoreRecords.map(cs => cs.assignedBy).filter(Boolean))];
    const assignedByUsers = assignedByUserIds.length > 0
      ? await User.findAll({
          where: { id: { [Op.in]: assignedByUserIds } },
          attributes: ['id', 'name', 'email', 'phone', 'userType'],
          raw: true,
        })
      : [];
    const userMap = Object.fromEntries(assignedByUsers.map(u => [u.id, u]));
    const assignedByMap = {};
    for (const cs of campaignStoreRecords) {
      if (cs.assignedBy && userMap[cs.assignedBy]) {
        assignedByMap[cs.campaignId] = userMap[cs.assignedBy];
      }
    }

    const formatted = rows.map(r => {
      const obj = formatCampaignObject(r);

      const lightCatalogues = Array.isArray(obj.catalogues)
        ? obj.catalogues.map(c => ({ id: c.id, name: c.name }))
        : [];

      const lightStores = Array.isArray(obj.stores)
        ? obj.stores.map(s => ({
            id: s.id,
            storeCode: s.storeCode,
            name: s.storeDetails?.name || null,
          }))
        : [];

      const customerCount = Array.isArray(obj.customers) ? obj.customers.length : 0;

      const assignedByObj = assignedByMap[r.id] || null;

      return {
        id: obj.id,
        campaignName: obj.campaignName,
        brandId: obj.brandId,
        sendType: obj.sendType,
        startDate: obj.startDate,
        endDate: obj.endDate,
        status: obj.status,
        isActive: obj.isActive,
        createdBy: obj.createdBy,
        updatedBy: obj.updatedBy,
        lastSentAt: obj.lastSentAt,
        createdAt: obj.createdAt,
        updatedAt: obj.updatedAt,
        sendAfter: obj.sendAfter,
        catalogueCount: lightCatalogues.length,
        storeCount: lightStores.length,
        customerCount: customerCount,
        catalogues: lightCatalogues,
        stores: lightStores,
        creator: obj.creator || null,
        assignedBy: assignedByObj,
      };
    });

    return { totalRecords: count, totalPages: Math.ceil(count / limit), currentPage: page, limit, data: formatted };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STORE USER: GET CAMPAIGN BY ID
  // GET /store/getCampaignById/:id
  // ───────────────────────────────────────────────────────────────────────────
  static async getStoreById(id, req) {
    const { brandId } = req.user;
    const currentUserId = req.user.userId || req.user.id;

    const userStoreIds = await getAccessibleStoreIds(req);

    const storeMapping = await CampaignStore.findOne({
      where: { campaignId: Number(id), storeId: { [Op.in]: userStoreIds } },
    });
    if (!storeMapping) {
      return { error: 'Campaign not found or not assigned to your store', status: 404 };
    }

    const campaign = await Campaign.findOne({
      where: { id: Number(id), brandId, isActive: true },
      include: campaignIncludes(true),
    });
    if (!campaign) return { error: 'Campaign not found', status: 404 };

    const obj = formatCampaignObject(campaign);

    // Populate full catalogue details without shareToken
    const catIds = (obj.catalogues || []).map(c => c.id).filter(Boolean);
    if (catIds.length > 0) {
      obj.catalogues = await getFullCataloguesForCampaign(catIds, brandId);
    } else {
      obj.catalogues = [];
    }
    obj.catalogueCount = obj.catalogues.length;
    obj.customerCount = Array.isArray(obj.customers) ? obj.customers.length : 0;

    return { data: obj };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STORE USER: CONFIGURE CAMPAIGN (sendType + dates + goes live)
  // PUT /store/configure/:id
  // ───────────────────────────────────────────────────────────────────────────
  static async configure(id, body, req) {
    const { brandId } = req.user;
    const currentUserId = req.user.userId || req.user.id;

    const userStoreIds = await getAccessibleStoreIds(req);
    const storeMapping = await CampaignStore.findOne({
      where: { campaignId: Number(id), storeId: { [Op.in]: userStoreIds } },
    });
    if (!storeMapping) {
      return { error: 'Campaign not found or not assigned to your store', status: 404 };
    }

    const campaign = await Campaign.findOne({ where: { id: Number(id), brandId, isActive: true } });
    if (!campaign) return { error: 'Campaign not found', status: 404 };

    if (body?.status === 'ended' || body?.sendType === 'ended') {
      await campaign.update({ status: 'ended', endDate: new Date(), updatedBy: currentUserId });
      await _invalidateCampaignCache(brandId, campaign.id);
      const updated = await Campaign.findOne({
        where: { id: campaign.id },
        include: campaignIncludes(true),
      });
      const obj = formatCampaignObject(updated);
      obj.catalogueCount = Array.isArray(obj.catalogues) ? obj.catalogues.length : 0;
      obj.customerCount = Array.isArray(obj.customers) ? obj.customers.length : 0;
      return { data: obj };
    }

    const { sendType, sendAfter, startDate, endDate } = body || {};

    if (!sendType || !['immediate', 'scheduled'].includes(sendType)) {
      return { error: 'sendType is required and must be "immediate" or "scheduled"', status: 400 };
    }

    const updateData = { sendType, updatedBy: currentUserId };

    if (sendType === 'immediate') {
      // For immediate: one-shot push completed, status set directly to 'ended'
      const now = new Date();
      updateData.startDate = now;
      updateData.endDate = now;
      updateData.lastSentAt = now;
      updateData.sendAfterValue = null;
      updateData.sendAfterUnit = null;
      updateData.status = 'ended';

    } else if (sendType === 'scheduled') {
      // Require startDate, endDate, sendAfter
      if (!startDate) return { error: 'startDate is required for scheduled campaigns', status: 400 };
      if (!endDate) return { error: 'endDate is required for scheduled campaigns', status: 400 };
      if (!sendAfter || !sendAfter.value || !sendAfter.unit) {
        return { error: 'sendAfter (value + unit) is required for scheduled campaigns', status: 400 };
      }

      const start = new Date(startDate);
      const end = new Date(endDate);
      if (isNaN(start.getTime())) return { error: 'startDate must be a valid date', status: 400 };
      if (isNaN(end.getTime())) return { error: 'endDate must be a valid date', status: 400 };
      if (end.getTime() <= start.getTime()) {
        return { error: 'endDate must be greater than startDate', status: 400 };
      }

      const numVal = Number(sendAfter.value);
      if (isNaN(numVal) || numVal <= 0) {
        return { error: 'sendAfter.value must be a number greater than 0', status: 400 };
      }
      const allowedUnits = ['minutes', 'hours', 'days', 'weeks'];
      if (!allowedUnits.includes(sendAfter.unit)) {
        return { error: 'sendAfter.unit must be one of minutes, hours, days, or weeks', status: 400 };
      }

      updateData.startDate = start;
      updateData.endDate = end;
      updateData.sendAfterValue = numVal;
      updateData.sendAfterUnit = sendAfter.unit;

      // Auto-calculate status
      const now = new Date();
      if (now < start) {
        updateData.status = 'scheduled';
      } else {
        updateData.status = 'live';
      }
    }

    await campaign.update(updateData);
    await _invalidateCampaignCache(brandId, campaign.id);

    const updated = await Campaign.findOne({
      where: { id: campaign.id },
      include: campaignIncludes(true),
    });
    const obj = formatCampaignObject(updated);
    obj.catalogueCount = Array.isArray(obj.catalogues) ? obj.catalogues.length : 0;
    obj.customerCount = Array.isArray(obj.customers) ? obj.customers.length : 0;
    return { data: obj };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STORE USER: ADD CUSTOMERS TO CAMPAIGN
  // POST /store/addCustomers/:id
  // ───────────────────────────────────────────────────────────────────────────
  static async addCustomers(id, body, req) {
    const { brandId } = req.user;
    const currentUserId = req.user.userId || req.user.id;

    const userStoreIds = await getAccessibleStoreIds(req);
    const storeMapping = await CampaignStore.findOne({
      where: { campaignId: Number(id), storeId: { [Op.in]: userStoreIds } },
    });
    if (!storeMapping) {
      return { error: 'Campaign not found or not assigned to your store', status: 404 };
    }

    const campaign = await Campaign.findOne({ where: { id: Number(id), brandId, isActive: true } });
    if (!campaign) return { error: 'Campaign not found', status: 404 };

    const { customerIds = [] } = body || {};
    const targetCustomerIds = [...new Set(customerIds.map(c => Number(c)).filter(Boolean))];
    if (targetCustomerIds.length === 0) return { error: 'customerIds array is required', status: 400 };

    const customers = await Customer.findAll({ where: { id: { [Op.in]: targetCustomerIds }, brandId } });
    if (customers.length !== targetCustomerIds.length) {
      return { error: 'One or more customers not found or do not belong to your brand', status: 404 };
    }

    const storeId = storeMapping.storeId;
    await CampaignCustomer.bulkCreate(
      targetCustomerIds.map(cId => ({
        campaignId: campaign.id, customerId: cId, storeId, brandId, addedBy: currentUserId,
      })),
      { ignoreDuplicates: true }
    );

    await _invalidateCampaignCache(brandId, campaign.id);

    // Fetch actor details
    const actor = await User.findOne({
      where: { id: currentUserId },
      attributes: ['id', 'name', 'email', 'phone', 'userType'],
    });

    return {
      data: {
        campaign: { id: campaign.id, name: campaign.campaignName },
        addedBy: actor ? { id: actor.id, name: actor.name, email: actor.email, phone: actor.phone, userType: actor.userType } : null,
        addedCount: customers.length,
        customers: customers.map(c => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          email: c.email,
        })),
      },
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STORE USER: REMOVE CUSTOMERS FROM CAMPAIGN (Bulk)
  // DELETE /store/removeCustomers/:id
  // Body: { "customerIds": [10, 11, 12] }
  // ───────────────────────────────────────────────────────────────────────────
  static async removeCustomers(id, body, req) {
    const { brandId } = req.user;
    const currentUserId = req.user.userId || req.user.id;

    const userStoreIds = await getAccessibleStoreIds(req);
    const storeMapping = await CampaignStore.findOne({
      where: { campaignId: Number(id), storeId: { [Op.in]: userStoreIds } },
    });
    if (!storeMapping) {
      return { error: 'Campaign not found or not assigned to your store', status: 404 };
    }

    const campaign = await Campaign.findOne({ where: { id: Number(id), brandId, isActive: true } });
    if (!campaign) return { error: 'Campaign not found', status: 404 };

    const { customerIds = [] } = body || {};
    const targetCustomerIds = [...new Set(customerIds.map(c => Number(c)).filter(Boolean))];
    if (targetCustomerIds.length === 0) {
      return { error: 'customerIds array is required and must contain at least one id', status: 400 };
    }

    // Fetch customer details BEFORE deleting
    const customers = await Customer.findAll({
      where: { id: { [Op.in]: targetCustomerIds }, brandId },
      attributes: ['id', 'name', 'phone', 'email'],
    });

    const deletedCount = await CampaignCustomer.destroy({
      where: {
        campaignId: campaign.id,
        customerId: { [Op.in]: targetCustomerIds },
      },
    });

    await _invalidateCampaignCache(brandId, campaign.id);

    // Fetch actor details
    const actor = await User.findOne({
      where: { id: currentUserId },
      attributes: ['id', 'name', 'email', 'phone', 'userType'],
    });

    return {
      data: {
        campaign: { id: campaign.id, name: campaign.campaignName },
        removedBy: actor ? { id: actor.id, name: actor.name, email: actor.email, phone: actor.phone, userType: actor.userType } : null,
        requestedCount: targetCustomerIds.length,
        removedCount: deletedCount,
        customers: customers.map(c => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          email: c.email,
        })),
      },
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // CRON HELPER: SHARE CATALOGUE TO A SPECIFIC CUSTOMER
  // ───────────────────────────────────────────────────────────────────────────
  static async shareCatalogueToCustomer(campaign, catalogue, customer) {
    if (!catalogue || !catalogue.id) return { error: 'Invalid catalogue' };
    if (!customer || !customer.id) return { error: 'Invalid customer' };
    if (!customer.phone) return { error: `Customer #${customer.id} has no phone number` };

    if (catalogue.brandId && campaign.brandId && Number(catalogue.brandId) !== Number(campaign.brandId)) {
      return { error: 'Catalogue does not belong to campaign brand' };
    }
    if (catalogue.isActive === false) return { error: `Catalogue #${catalogue.id} is inactive` };

    const productCount = await CatalogueProduct.count({ where: { catalogueId: catalogue.id } });
    if (productCount === 0) return { error: `Catalogue #${catalogue.id} has no products` };

    // Generate/reuse permanent shareToken (write ONLY if null)
    let shareToken = catalogue.shareToken;
    if (!shareToken) {
      shareToken = uuidv4();
      await Catalogue.update({ shareToken }, { where: { id: catalogue.id } });
    }

    const baseUrl = await getMicrositeUrl(campaign.brandId);
    const shareUrl = `${baseUrl}/catalogue?token=${shareToken}`;
    const cleanPhone = String(customer.phone).replace(/\D/g, '');
    // ✅ Ensure phone format is 91 + 10 digits for WhatsApp
    const last10 = cleanPhone.slice(-10);
    const phoneForWhatsApp = `91${last10}`;
    const whatsappUrl = `https://api.whatsapp.com/send?phone=${phoneForWhatsApp}&text=${encodeURIComponent(shareUrl)}`;

    return {
      success: true,
      shareToken,
      shareUrl,
      whatsappUrl,
      customerPhone: customer.phone,
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // CRON: PROCESS LIVE CAMPAIGNS (Immediate + Scheduled)
  // ───────────────────────────────────────────────────────────────────────────
  static async processLiveCampaigns() {
    try {
      const campaigns = await Campaign.findAll({
        where: {
          isActive: true,
          status: { [Op.in]: ['live', 'scheduled'] },
        },
        include: [
          {
            model: Catalogue, as: 'catalogues',
            attributes: ['id', 'name', 'brandId', 'isActive', 'shareToken'],
            through: { attributes: [] },
          },
          {
            model: CampaignCustomer, as: 'campaignCustomers',
            include: [{ model: Customer, as: 'customer', attributes: ['id', 'name', 'phone', 'email'] }],
          },
        ],
      });

      const now = new Date();

      for (const campaign of campaigns) {
        try {
          // ── Scheduled: Status management ──────────────────────────────────
          if (campaign.sendType === 'scheduled') {
            if (campaign.endDate && now > new Date(campaign.endDate)) {
              // Auto-end
              await campaign.update({ status: 'ended' });
              console.log(`[CampaignCron] Campaign #${campaign.id} auto-ended (endDate reached).`);
              continue;
            }
            if (campaign.startDate && now < new Date(campaign.startDate)) {
              // Not started yet
              continue;
            }
            // Activate if still scheduled but startDate passed
            if (campaign.status === 'scheduled') {
              await campaign.update({ status: 'live' });
            }
          }

          // ╔══════════════════════════════════════════════════════════════════╗
          // ║  AUTO-SHARE LOGIC — Temporarily disabled (will enable later)   ║
          // ║  All lines preserved below, just commented out.                ║
          // ╚══════════════════════════════════════════════════════════════════╝

          // // ── Immediate: skip if already shared once ─────────────────────────
          // if (campaign.sendType === 'immediate' && campaign.lastSentAt) {
          //   continue;
          // }

          // // ── Scheduled: check sendAfter delay window ────────────────────────
          // if (campaign.sendType === 'scheduled' && campaign.sendAfterValue && campaign.sendAfterUnit) {
          //   if (campaign.lastSentAt) {
          //     let delayMs = 0;
          //     const val = Number(campaign.sendAfterValue);
          //     switch (campaign.sendAfterUnit) {
          //       case 'minutes': delayMs = val * 60 * 1000; break;
          //       case 'hours': delayMs = val * 60 * 60 * 1000; break;
          //       case 'days': delayMs = val * 24 * 60 * 60 * 1000; break;
          //       case 'weeks': delayMs = val * 7 * 24 * 60 * 60 * 1000; break;
          //     }
          //     if (now.getTime() < new Date(campaign.lastSentAt).getTime() + delayMs) {
          //       continue; // Window not elapsed
          //     }
          //   }
          // }

          // // ── Fetch customers ────────────────────────────────────────────────
          // const customers = (campaign.campaignCustomers || [])
          //   .map(cc => cc.customer)
          //   .filter(Boolean);

          // if (customers.length === 0) {
          //   console.warn(`[CampaignCron] Campaign #${campaign.id}: No customers assigned, skipping.`);
          //   continue;
          // }

          // // ── Fetch catalogues ───────────────────────────────────────────────
          // const catalogues = campaign.catalogues || [];
          // if (catalogues.length === 0) {
          //   console.warn(`[CampaignCron] Campaign #${campaign.id}: No catalogues linked, skipping.`);
          //   continue;
          // }

          // // ── Share each catalogue to each customer ──────────────────────────
          // let successCount = 0;
          // for (const customer of customers) {
          //   for (const cat of catalogues) {
          //     try {
          //       const res = await CampaignService.shareCatalogueToCustomer(campaign, cat, customer);
          //       if (res && res.success) {
          //         successCount++;
          //         console.log(`[CampaignCron] Campaign #${campaign.id} → Catalogue #${cat.id} → Customer ${res.customerPhone} ✅`);
          //       } else {
          //         console.warn(`[CampaignCron] Campaign #${campaign.id} → Catalogue #${cat.id} → Customer #${customer.id} ⚠️ ${res?.error}`);
          //       }
          //     } catch (e) {
          //       console.error(`[CampaignCron] Exception Campaign #${campaign.id} → Catalogue #${cat.id}:`, e.message);
          //     }
          //   }
          // }

          // // ── Update lastSentAt on success ───────────────────────────────────
          // if (successCount > 0) {
          //   await campaign.update({ lastSentAt: now });
          //   console.log(`[CampaignCron] Campaign #${campaign.id}: ${successCount} share(s) sent, lastSentAt updated.`);
          // }

        } catch (campErr) {
          console.error(`[CampaignCron] Exception processing Campaign #${campaign.id}:`, campErr.message);
        }
      }
    } catch (err) {
      console.error('[CampaignCron Process Error]', err);
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // INIT CRON SCHEDULER
  // ───────────────────────────────────────────────────────────────────────────
  static initCampaignCron() {
    console.log('⏰ [CampaignCron] Initializing campaign automation cron (* * * * *)...');
    cron.schedule('* * * * *', async () => {
      await CampaignService.processLiveCampaigns();
    });
  }
}
