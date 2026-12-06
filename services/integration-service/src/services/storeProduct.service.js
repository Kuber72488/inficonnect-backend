import { Op } from 'sequelize';
import { Store, Product, StoreProduct, ProductVariant, sequelize } from '../../../../shared/models/index.js';

export class StoreProductService {

  static async assignProductsToStore(payload, user) {
    const { storeId, productIds, variantIds, status = 'active' } = payload;
    const brandId = user?.brandId;
    const userId = user?.userId;

    if (!brandId) {
      return { error: 'Brand ID is required (must be authenticated)', status: 400 };
    }
    if (!storeId) {
      return { error: 'storeId is required', status: 400 };
    }

    const hasProducts = Array.isArray(productIds) && productIds.length > 0;
    const hasVariants = Array.isArray(variantIds) && variantIds.length > 0;
    if (!hasProducts && !hasVariants) {
      return { error: 'At least one of productIds or variantIds is required as a non-empty array', status: 400 };
    }

    // 1. Verify store exists and belongs to brand
    const store = await Store.findOne({ where: { id: storeId, brandId } });
    if (!store) {
      return { error: `Store with ID ${storeId} not found under this brand`, status: 404 };
    }

    const resolvedMappings = [];

    // 2. Resolve all Product IDs into Variant IDs (only fetch Variant ID attribute)
    if (hasProducts) {
      const products = await Product.findAll({
        where: {
          id: { [Op.in]: productIds },
          brandId
        },
        include: [{
          model: ProductVariant,
          as: 'variants',
          attributes: ['id']
        }]
      });

      if (products.length !== productIds.length) {
        return { error: 'One or more productIds are invalid or do not belong to this brand', status: 400 };
      }

      // Validation: Block assignment of archived products
      const archivedProduct = products.find(p => p.status && (p.status.toLowerCase() === 'archived' || p.status.toLowerCase() === 'archive'));
      if (archivedProduct) {
        return { error: `Product '${archivedProduct.title || archivedProduct.id}' is archived and cannot be assigned to store`, status: 400 };
      }

      for (const product of products) {
        if (product.variants && product.variants.length > 0) {
          for (const variant of product.variants) {
            resolvedMappings.push({ productId: product.id, variantId: variant.id });
          }
        }
      }
    }

    // 3. Resolve all Variant IDs to Parent Products (only fetch Product validation attributes)
    if (hasVariants) {
      const variants = await ProductVariant.findAll({
        where: {
          id: { [Op.in]: variantIds }
        },
        include: [{
          model: Product,
          as: 'product',
          attributes: ['id', 'brandId', 'status', 'title'],
          where: { brandId }
        }]
      });

      if (variants.length !== variantIds.length) {
        return { error: 'One or more variantIds are invalid or their parent products do not belong to this brand', status: 400 };
      }

      // Validation: Block assignment of variants belonging to archived products
      const archivedVariant = variants.find(v => v.product && v.product.status && (v.product.status.toLowerCase() === 'archived' || v.product.status.toLowerCase() === 'archive'));
      if (archivedVariant) {
        return { error: `Product '${archivedVariant.product.title || archivedVariant.product.id}' is archived and cannot be assigned to store`, status: 400 };
      }

      for (const variant of variants) {
        resolvedMappings.push({ productId: variant.productId, variantId: variant.id });
      }
    }

    // 4. Deduplicate resolved mappings in memory
    const uniqueMappingsMap = new Map();
    for (const mapping of resolvedMappings) {
      const key = `${mapping.productId}-${mapping.variantId}`;
      if (!uniqueMappingsMap.has(key)) {
        uniqueMappingsMap.set(key, mapping);
      }
    }
    const deduplicatedMappings = Array.from(uniqueMappingsMap.values());
    if (deduplicatedMappings.length === 0) {
      return { error: 'No valid variants found to assign to the store', status: 400 };
    }

    // 5. Perform upserts/insert mappings in a transaction
    const transaction = await sequelize.transaction();
    try {
      const results = [];
      for (const mapping of deduplicatedMappings) {
        const [dbMapping, created] = await StoreProduct.findOrCreate({
          where: { storeId, productId: mapping.productId, variantId: mapping.variantId, brandId },
          defaults: {
            brandId,
            storeCode: store.storeCode,
            status,
            assignedBy: userId
          },
          transaction
        });

        if (!created) {
          // Update details if already existed
          await dbMapping.update({
            storeCode: store.storeCode,
            status,
            assignedBy: userId
          }, { transaction });
        }
        results.push(dbMapping);
      }

      await transaction.commit();

      // Retrieve and return formatted mapped objects (Catalogue style)
      const finalMappings = await StoreProduct.findAll({
        where: {
          brandId,
          storeId,
          [Op.or]: deduplicatedMappings.map(m => ({ productId: m.productId, variantId: m.variantId }))
        },
        include: [
          { model: Product, as: 'product' },
          { model: ProductVariant, as: 'variant' }
        ]
      });

      const formattedMappings = finalMappings.map(item => {
        const productObj = item.product ? item.product.toJSON() : null;
        const variantObj = item.variant ? item.variant.toJSON() : null;
        return {
          mappingId: item.id,
          product: productObj ? {
            ...productObj,
            variant: variantObj
          } : null
        };
      });

      return { data: { success: true, count: formattedMappings.length, mappings: formattedMappings } };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  static async unassignProductsFromStore(payload, user) {
    const { storeId, productIds, variantIds } = payload;
    const brandId = user?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required (must be authenticated)', status: 400 };
    }
    if (!storeId) {
      return { error: 'storeId is required', status: 400 };
    }

    const hasProducts = Array.isArray(productIds) && productIds.length > 0;
    const hasVariants = Array.isArray(variantIds) && variantIds.length > 0;
    if (!hasProducts && !hasVariants) {
      return { error: 'At least one of productIds or variantIds is required as a non-empty array', status: 400 };
    }

    // Verify store exists and belongs to brand
    const store = await Store.findOne({ where: { id: storeId, brandId } });
    if (!store) {
      return { error: `Store with ID ${storeId} not found under this brand`, status: 404 };
    }

    const transaction = await sequelize.transaction();
    try {
      let deletedCount = 0;
      if (hasProducts) {
        deletedCount += await StoreProduct.destroy({
          where: {
            brandId,
            storeId,
            productId: { [Op.in]: productIds }
          },
          transaction
        });
      }
      if (hasVariants) {
        deletedCount += await StoreProduct.destroy({
          where: {
            brandId,
            storeId,
            variantId: { [Op.in]: variantIds }
          },
          transaction
        });
      }

      await transaction.commit();
      return { data: { success: true, unassignedCount: deletedCount } };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  static async listStoreProducts(storeId, params, user) {
    const brandId = user?.brandId;
    if (!brandId) {
      return { error: 'Brand ID is required (must be authenticated)', status: 400 };
    }

    // Verify store exists and belongs to brand
    const store = await Store.findOne({ where: { id: storeId, brandId } });
    if (!store) {
      return { error: `Store with ID ${storeId} not found under this brand`, status: 404 };
    }

    const { page = 1, limit = 10, search = '', status } = params;
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 10;
    const offset = (pageNum - 1) * limitNum;

    const storeProductWhere = { storeId };
    if (status) {
      storeProductWhere.status = status;
    }


    if (search && typeof search === 'string' && search.trim()) {
      const searchTerm = search.trim();
      const searchPattern = `%${searchTerm}%`;

      storeProductWhere[Op.or] = [
        // Product fields
        { '$product.title$': { [Op.iLike]: searchPattern } },
        { '$product.handle$': { [Op.iLike]: searchPattern } },
        { '$product.product_id$': { [Op.iLike]: searchPattern } },
        // Variant fields
        { '$variant.sku$': { [Op.iLike]: searchPattern } },
        { '$variant.barcode$': { [Op.iLike]: searchPattern } },
        { '$variant.variant_id$': { [Op.iLike]: searchPattern } },
        { '$variant.title$': { [Op.iLike]: searchPattern } },
        { '$variant.size$': { [Op.iLike]: searchPattern } },
        { '$variant.price$': { [Op.iLike]: searchPattern } },
        sequelize.where(
          sequelize.cast(sequelize.col('variant.id'), 'text'),
          { [Op.iLike]: searchPattern }
        ),
        sequelize.where(
          sequelize.cast(sequelize.col('variant.inventory_quantity'), 'text'),
          { [Op.iLike]: searchPattern }
        ),
      ];
    }

    const { count, rows } = await StoreProduct.findAndCountAll({
      where: storeProductWhere,
      include: [
        {
          model: Product,
          as: 'product',
          where: { brandId },
          required: true
        },
        {
          model: ProductVariant,
          as: 'variant',
          required: true
        }
      ],
      distinct: true,
      limit: limitNum,
      offset: offset,
      order: [['createdAt', 'DESC']]
    });

    const totalPages = Math.ceil(count / limitNum);

    return {
      data: {
        products: rows.map(item => {
          const productObj = item.product.toJSON();
          const variantObj = item.variant.toJSON();
          return {
            mappingId: item.id,
            mappingStatus: item.status,
            assignedBy: item.assignedBy,
            mappingCreatedAt: item.createdAt,
            mappingUpdatedAt: item.updatedAt,
            product: {
              ...productObj,
              variant: variantObj
            }
          };
        }),
        pagination: {
          totalItems: count,
          totalPages,
          currentPage: pageNum,
          pageSize: limitNum
        }
      }
    };
  }

  static async updateProductMappingStatus(payload, user) {
    const { storeId, productId, variantId, status } = payload;
    const brandId = user?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required (must be authenticated)', status: 400 };
    }
    if (!storeId || !status) {
      return { error: 'storeId and status are required', status: 400 };
    }
    if (!productId && !variantId) {
      return { error: 'Either productId or variantId is required', status: 400 };
    }

    // Verify store exists and belongs to brand
    const store = await Store.findOne({ where: { id: storeId, brandId } });
    if (!store) {
      return { error: `Store with ID ${storeId} not found under this brand`, status: 404 };
    }

    const transaction = await sequelize.transaction();
    try {
      const whereClause = { brandId, storeId };
      if (variantId) {
        whereClause.variantId = variantId;
      } else {
        whereClause.productId = productId;
      }

      const [updatedCount] = await StoreProduct.update({ status }, {
        where: whereClause,
        transaction
      });

      if (updatedCount === 0) {
        await transaction.rollback();
        return { error: 'Product mapping not found or no changes made', status: 404 };
      }

      const updatedMappings = await StoreProduct.findAll({
        where: whereClause,
        transaction
      });

      await transaction.commit();
      return { data: variantId ? updatedMappings[0] : updatedMappings };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
}
