import { AttributeService } from '../services/attribute.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

const handle = (fn) => async (req, res) => {
    try {
        const result = await fn(req, res);
        if (result?.error) {
            return res.status(result.status || statusMaker.badRequest)
                .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
        }
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result?.data ?? result));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};

// ── Categories ──────────────────────────────────────────────────────────
export const createCategory = handle((req) => AttributeService.createCategory(req.body, req));
export const getAllCategories = handle((req) => AttributeService.getAllCategories(req).then(data => ({ data })));
export const getCategoryById = async (req, res) => {
    try {
        const data = await AttributeService.getCategoryById(req.params.id, req);
        if (!data) return res.status(statusMaker.notFound).json(errorMessage(statusMaker.notFound, { message: apimessages.notFound }));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};
export const updateCategory = handle((req) => AttributeService.updateCategory(req.params.id, req.body, req));
export const deleteCategory = handle((req) => AttributeService.deleteCategory(req.params.id, req));

// ── Attribute Definitions ──────────────────────────────────────────────
export const createAttribute = handle((req) => AttributeService.createAttribute(req.body, req));
export const getAllAttributes = handle((req) => AttributeService.getAllAttributes(req).then(data => ({ data })));
export const getAttributeById = async (req, res) => {
    try {
        const data = await AttributeService.getAttributeById(req.params.id, req);
        if (!data) return res.status(statusMaker.notFound).json(errorMessage(statusMaker.notFound, { message: apimessages.notFound }));
        return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
    } catch (error) {
        return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
    }
};
export const updateAttribute = handle((req) => AttributeService.updateAttribute(req.params.id, req.body, req));
export const deleteAttribute = handle((req) => AttributeService.deleteAttribute(req.params.id, req));

// ── Attribute Values ───────────────────────────────────────────────────
export const addValue = handle((req) => AttributeService.addValue(req.params.attributeId, req.body, req));
export const getValues = handle((req) => AttributeService.getValues(req.params.attributeId, req).then(data => ({ data })));
export const updateValue = handle((req) => AttributeService.updateValue(req.params.valueId, req.body, req));
export const deleteValue = handle((req) => AttributeService.deleteValue(req.params.valueId, req));

// ── Category ↔ Attribute Mapping ───────────────────────────────────────
export const mapAttributeToCategory = handle((req) => AttributeService.mapAttributeToCategory(req.params.categoryId, req.body, req));
export const unmapAttributeFromCategory = handle((req) => AttributeService.unmapAttributeFromCategory(req.params.categoryId, req.params.attributeId, req));

// ── Resolved Schema (customer-form ke liye) ────────────────────────────
export const getCategorySchema = handle((req) => AttributeService.getCategorySchema(req.params.categoryId, req));