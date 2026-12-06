import { Op } from 'sequelize';
import {
    AttributeCategory, Attribute, AttributeValue, CategoryAttribute,
} from '../../../../shared/models/index.js';

// ⚠️ STRICT BRAND ISOLATION — har query brandId se scoped hai. Koi bhi
// "global / shared default" nahi hota. Tanishq ka data Snitch ko, ya
// kisi bhi doosre brand ko kabhi nahi dikhega — sirf jis brand ne
// create kiya hai usी brand ko dikhega.

export class AttributeService {

    // ═══════════════════════════════════════════════════════════════════
    // CATEGORIES
    // ═══════════════════════════════════════════════════════════════════
    static async createCategory(body, req) {
        const { industry, name, code, parentId, icon, displayOrder } = body;
        const { userId, brandId } = req.user;

        if (!['jewellery', 'clothing'].includes(industry)) {
            return { error: "industry must be 'jewellery' or 'clothing'", status: 400 };
        }
        if (!name?.trim() || !code?.trim()) {
            return { error: 'name and code are required', status: 400 };
        }

        const slug = code.trim().toLowerCase().replace(/\s+/g, '_');
        const existing = await AttributeCategory.findOne({ where: { brandId, code: slug } });
        if (existing) return { error: 'Category with this code already exists', status: 409 };

        const category = await AttributeCategory.create({
            brandId, industry, name: name.trim(), code: slug,
            parentId: parentId || null, icon: icon || null,
            displayOrder: displayOrder ?? 0, createdBy: userId,
        });
        return { data: category };
    }

    static async getAllCategories(req) {
        const { brandId } = req.user;
        const { industry, search } = req.query;

        const where = { brandId };
        if (industry) where.industry = industry;
        if (search?.trim()) where.name = { [Op.iLike]: `%${search.trim()}%` };

        return AttributeCategory.findAll({
            where,
            order: [['industry', 'ASC'], ['displayOrder', 'ASC'], ['name', 'ASC']],
        });
    }

    static async getCategoryById(id, req) {
        const { brandId } = req.user;
        return AttributeCategory.findOne({
            where: { id, brandId },
            include: [{
                model: Attribute, as: 'attributes',
                through: { attributes: ['isRequired', 'displayOrder'] },
            }],
        });
    }

    static async updateCategory(id, body, req) {
        const { userId, brandId } = req.user;
        const category = await AttributeCategory.findOne({ where: { id, brandId } });
        if (!category) return { error: 'Category not found', status: 404 };

        const { name, icon, displayOrder, isActive } = body;
        await category.update({
            ...(name !== undefined && { name: name.trim() }),
            ...(icon !== undefined && { icon }),
            ...(displayOrder !== undefined && { displayOrder }),
            ...(isActive !== undefined && { isActive }),
            updatedBy: userId,
        });
        return { data: category };
    }

    static async deleteCategory(id, req) {
        const { brandId } = req.user;
        const category = await AttributeCategory.findOne({ where: { id, brandId } });
        if (!category) return { error: 'Category not found', status: 404 };

        await category.destroy();
        return { data: null };
    }

    // ═══════════════════════════════════════════════════════════════════
    // ATTRIBUTE DEFINITIONS
    // ═══════════════════════════════════════════════════════════════════
    static async createAttribute(body, req) {
        const { industry = 'both', name, code, inputType = 'dropdown', unit, isRequired, displayOrder } = body;
        const { userId, brandId } = req.user;

        if (!name?.trim() || !code?.trim()) return { error: 'name and code are required', status: 400 };
        if (!['dropdown', 'multiselect', 'text', 'number', 'boolean'].includes(inputType)) {
            return { error: 'Invalid inputType', status: 400 };
        }

        const slug = code.trim().toLowerCase().replace(/\s+/g, '_');
        const existing = await Attribute.findOne({ where: { brandId, code: slug } });
        if (existing) return { error: 'Attribute with this code already exists', status: 409 };

        const attribute = await Attribute.create({
            brandId, industry, name: name.trim(), code: slug, inputType,
            unit: unit || null, isRequired: !!isRequired, displayOrder: displayOrder ?? 0,
            createdBy: userId,
        });
        return { data: attribute };
    }

    static async getAllAttributes(req) {
        const { brandId } = req.user;
        const { industry, search } = req.query;

        const where = { brandId };
        if (industry) where.industry = { [Op.in]: [industry, 'both'] };
        if (search?.trim()) where.name = { [Op.iLike]: `%${search.trim()}%` };

        return Attribute.findAll({
            where,
            include: [{ model: AttributeValue, as: 'values', where: { isActive: true }, required: false }],
            order: [['displayOrder', 'ASC'], ['name', 'ASC']],
        });
    }

    static async getAttributeById(id, req) {
        const { brandId } = req.user;
        return Attribute.findOne({
            where: { id, brandId },
            include: [{ model: AttributeValue, as: 'values', order: [['displayOrder', 'ASC']] }],
        });
    }

    static async updateAttribute(id, body, req) {
        const { userId, brandId } = req.user;
        const attribute = await Attribute.findOne({ where: { id, brandId } });
        if (!attribute) return { error: 'Attribute not found', status: 404 };

        const { name, inputType, unit, isRequired, displayOrder, isActive } = body;
        await attribute.update({
            ...(name !== undefined && { name: name.trim() }),
            ...(inputType !== undefined && { inputType }),
            ...(unit !== undefined && { unit }),
            ...(isRequired !== undefined && { isRequired }),
            ...(displayOrder !== undefined && { displayOrder }),
            ...(isActive !== undefined && { isActive }),
            updatedBy: userId,
        });
        return { data: attribute };
    }

    static async deleteAttribute(id, req) {
        const { brandId } = req.user;
        const attribute = await Attribute.findOne({ where: { id, brandId } });
        if (!attribute) return { error: 'Attribute not found', status: 404 };

        await attribute.destroy(); // cascades to AttributeValue + CategoryAttribute
        return { data: null };
    }

    // ═══════════════════════════════════════════════════════════════════
    // ATTRIBUTE VALUES  ← "koi add krega tabhi dropdown me value aayegi"
    // ═══════════════════════════════════════════════════════════════════
    static async addValue(attributeId, body, req) {
        const { userId, brandId } = req.user;
        const { value, displayOrder, isCustom } = body;

        if (!value?.trim()) return { error: 'value is required', status: 400 };

        const attribute = await Attribute.findOne({ where: { id: attributeId, brandId } });
        if (!attribute) return { error: 'Attribute not found', status: 404 };

        const existing = await AttributeValue.findOne({
            where: { attributeId, brandId, value: { [Op.iLike]: value.trim() } },
        });
        if (existing) return { error: 'This value already exists for the attribute', status: 409 };

        const newValue = await AttributeValue.create({
            attributeId,
            brandId,
            value: value.trim(),
            displayOrder: displayOrder ?? 0,
            isCustom: !!isCustom,
            createdBy: userId,
        });
        return { data: newValue };
    }

    static async getValues(attributeId, req) {
        const { brandId } = req.user;
        return AttributeValue.findAll({
            where: { attributeId, brandId, isActive: true },
            order: [['displayOrder', 'ASC'], ['value', 'ASC']],
        });
    }

    static async updateValue(valueId, body, req) {
        const { brandId } = req.user;
        const value = await AttributeValue.findOne({ where: { id: valueId, brandId } });
        if (!value) return { error: 'Value not found', status: 404 };

        const { value: newValue, displayOrder, isActive } = body;
        await value.update({
            ...(newValue !== undefined && { value: newValue.trim() }),
            ...(displayOrder !== undefined && { displayOrder }),
            ...(isActive !== undefined && { isActive }),
        });
        return { data: value };
    }

    static async deleteValue(valueId, req) {
        const { brandId } = req.user;
        const value = await AttributeValue.findOne({ where: { id: valueId, brandId } });
        if (!value) return { error: 'Value not found', status: 404 };

        await value.destroy();
        return { data: null };
    }

    // ═══════════════════════════════════════════════════════════════════
    // CATEGORY ↔ ATTRIBUTE MAPPING
    // ═══════════════════════════════════════════════════════════════════
    static async mapAttributeToCategory(categoryId, body, req) {
        const { brandId } = req.user;
        const { attributeId, isRequired, displayOrder } = body;
        if (!attributeId) return { error: 'attributeId is required', status: 400 };

        const category = await AttributeCategory.findOne({ where: { id: categoryId, brandId } });
        if (!category) return { error: 'Category not found', status: 404 };

        const attribute = await Attribute.findOne({ where: { id: attributeId, brandId } });
        if (!attribute) return { error: 'Attribute not found', status: 404 };

        const [mapping, created] = await CategoryAttribute.findOrCreate({
            where: { categoryId, attributeId },
            defaults: { categoryId, attributeId, isRequired: !!isRequired, displayOrder: displayOrder ?? 0 },
        });
        if (!created) {
            await mapping.update({
                ...(isRequired !== undefined && { isRequired }),
                ...(displayOrder !== undefined && { displayOrder }),
            });
        }
        return { data: mapping };
    }

    static async unmapAttributeFromCategory(categoryId, attributeId, req) {
        const { brandId } = req.user;

        // ownership check — category isi brand ki honi chahiye
        const category = await AttributeCategory.findOne({ where: { id: categoryId, brandId } });
        if (!category) return { error: 'Category not found', status: 404 };

        const deleted = await CategoryAttribute.destroy({ where: { categoryId, attributeId } });
        if (!deleted) return { error: 'Mapping not found', status: 404 };
        return { data: null };
    }

    // ═══════════════════════════════════════════════════════════════════
    // RESOLVED SCHEMA — Add-Customer jaisa form isi ek call se dynamically
    // render hota hai: category select karo → uske attributes + unke
    // current values mil jaate hain, sab is brand ke apne DB data se.
    // ═══════════════════════════════════════════════════════════════════
    static async getCategorySchema(categoryId, req) {
        const { brandId } = req.user;

        const category = await AttributeCategory.findOne({
            where: { id: categoryId, brandId, isActive: true },
        });
        if (!category) return { error: 'Category not found', status: 404 };

        const mappings = await CategoryAttribute.findAll({
            where: { categoryId },
            include: [{
                model: Attribute, as: 'attribute',
                where: { brandId, isActive: true },
                include: [{
                    model: AttributeValue, as: 'values',
                    where: { brandId, isActive: true },
                    required: false,
                }],
            }],
            order: [['displayOrder', 'ASC']],
        });

        const attributes = mappings
            .filter(m => m.attribute)
            .map(m => ({
                id: m.attribute.id,
                name: m.attribute.name,
                code: m.attribute.code,
                inputType: m.attribute.inputType,
                unit: m.attribute.unit,
                isRequired: m.isRequired,
                values: (m.attribute.values || [])
                    .sort((a, b) => a.displayOrder - b.displayOrder)
                    .map(v => ({ id: v.id, value: v.value })),
            }));

        return { data: { category, attributes } };
    }
}