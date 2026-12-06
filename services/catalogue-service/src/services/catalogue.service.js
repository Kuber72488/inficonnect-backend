import { Op } from 'sequelize';
import { CatalogueItem } from '../../../../shared/models/index.js';
import redisClient from '../../../../shared/utils/redisClient.js';

const CACHE_TTL = 120;

export class CatalogueService {

  static async getAllItems(req) {
    let { page = 1, limit = 10, search, category, parentId: queryParentId } = req.query;

    page  = Number(page);
    limit = Number(limit);

    // aapke UOM jaisa — search pe page reset
    if (search?.trim()) page = 1;

    const parentId = queryParentId ? queryParentId : req.user?.parentId;
    const offset   = (page - 1) * limit;

    const whereClause = { isActive: true };
    if (parentId)        whereClause.parentId = parentId;
    if (category?.trim()) whereClause.category = category.trim();
    if (search?.trim()) {
      whereClause[Op.or] = [
        { name:        { [Op.iLike]: `%${search.trim()}%` } },
        { description: { [Op.iLike]: `%${search.trim()}%` } },
      ];
    }

    const { count, rows } = await CatalogueItem.findAndCountAll({
      where:  whereClause,
      order:  [['createdAt', 'DESC']],
      limit,
      offset,
    });

    return {
      totalRecords: count,
      totalPages:   Math.ceil(count / limit),
      currentPage:  page,
      limit,
      data: rows,
    };
  }

  static async getItemById(id, parentId) {
    const cacheKey = `catalogue:item:${id}`;
    const cached   = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const item = await CatalogueItem.findOne({
      where: { id, ...(parentId && { parentId }) },
    });

    if (item) await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(item));
    return item;
  }

  static async createItem(req) {
    const { name, description, category, price, metadata } = req.body;
    const parentId = req.body.parentId || req.user?.parentId;
    const userRole = req.user?.role;

    // Duplicate check — aapke UOM jaisa
    const existing = await CatalogueItem.findOne({
      where: { name: name.trim(), parentId },
    });
    if (existing) return { error: 'Item name already exists', status: 409 };

    const item = await CatalogueItem.create({
      name:        name.trim(),
      description,
      category,
      price,
      metadata:    metadata || {},
      parentId,
      createdBy:   userRole,
      updatedBy:   userRole,
    });

    return { data: item };
  }

  static async updateItem(id, req) {
    const { name, description, category, price, parentId: bodyParentId } = req.body;
    const parentId = bodyParentId || req.user?.parentId;
    const userRole = req.user?.role;

    const item = await CatalogueItem.findOne({ where: { id, parentId } });
    if (!item) return { error: 'Item not found', status: 404 };

    // Duplicate name check (excluding self) — aapke UOM jaisa
    if (name) {
      const duplicate = await CatalogueItem.findOne({
        where: {
          name:     name.trim(),
          parentId,
          id:       { [Op.ne]: id },
        },
      });
      if (duplicate) return { error: 'Item name already exists', status: 409 };
    }

    await CatalogueItem.update(
      { name: name?.trim(), description, category, price, updatedBy: userRole },
      { where: { id, parentId } }
    );

    const updated = await CatalogueItem.findOne({ where: { id, parentId } });
    await redisClient.del(`catalogue:item:${id}`);
    return { data: updated };
  }

  static async deleteItem(id, parentId) {
    const item = await CatalogueItem.findOne({ where: { id, parentId } });
    if (!item) return { error: 'Item not found', status: 404 };

    await CatalogueItem.destroy({ where: { id, parentId } });
    await redisClient.del(`catalogue:item:${id}`);
    return { data: null };
  }
}
