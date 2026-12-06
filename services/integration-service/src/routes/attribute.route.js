import express from 'express';
import { authenticate, requirePermission } from '../../../../shared/middlewares/authenticate.js';
import {
    createCategory, getAllCategories, getCategoryById, updateCategory, deleteCategory,
    createAttribute, getAllAttributes, getAttributeById, updateAttribute, deleteAttribute,
    addValue, getValues, updateValue, deleteValue,
    mapAttributeToCategory, unmapAttributeFromCategory,
    getCategorySchema,
} from '../controllers/attribute.controller.js';

const router = express.Router();
const MODULE = 'Attributes'; // RBAC module naam — Roles/Permissions screen se assign karna hoga

// ── Categories (Finger Rings, Shirts, Sarees, ...) ────────────────────────
router.post('/categories', authenticate, requirePermission(MODULE, 'canWrite'), createCategory);
router.get('/categories', authenticate, requirePermission(MODULE, 'canRead'), getAllCategories);
router.get('/categories/:id', authenticate, requirePermission(MODULE, 'canRead'), getCategoryById);
router.put('/categories/:id', authenticate, requirePermission(MODULE, 'canUpdate'), updateCategory);
router.delete('/categories/:id', authenticate, requirePermission(MODULE, 'canDelete'), deleteCategory);

// ── Category ↔ Attribute mapping + resolved schema (customer form ke liye) ─
router.get('/categories/:categoryId/schema', authenticate, requirePermission(MODULE, 'canRead'), getCategorySchema);
router.post('/categories/:categoryId/map', authenticate, requirePermission(MODULE, 'canWrite'), mapAttributeToCategory);
router.delete('/categories/:categoryId/map/:attributeId', authenticate, requirePermission(MODULE, 'canDelete'), unmapAttributeFromCategory);

// ── Attribute Definitions (Ring Size, Metal Type, Fabric, ...) ────────────
router.post('/definitions', authenticate, requirePermission(MODULE, 'canWrite'), createAttribute);
router.get('/definitions', authenticate, requirePermission(MODULE, 'canRead'), getAllAttributes);
router.get('/definitions/:id', authenticate, requirePermission(MODULE, 'canRead'), getAttributeById);
router.put('/definitions/:id', authenticate, requirePermission(MODULE, 'canUpdate'), updateAttribute);
router.delete('/definitions/:id', authenticate, requirePermission(MODULE, 'canDelete'), deleteAttribute);

// ── Attribute Values — jaise "Ring Size 24" add karna ─────────────────────
router.post('/definitions/:attributeId/values', authenticate, requirePermission(MODULE, 'canWrite'), addValue);
router.get('/definitions/:attributeId/values', authenticate, requirePermission(MODULE, 'canRead'), getValues);
router.put('/values/:valueId', authenticate, requirePermission(MODULE, 'canUpdate'), updateValue);
router.delete('/values/:valueId', authenticate, requirePermission(MODULE, 'canDelete'), deleteValue);

export default router;