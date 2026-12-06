import { IntegrationService } from '../services/integration.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';
import { uploadToCloudinary } from '../config/cloudinary.js';

export const createIntegration = async (req, res) => {
  try {
    const result = await IntegrationService.createIntegration(req.body, req.user);
    if (result.error) {
      return res
        .status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }

    if (result.created === false) {
      return res
        .status(statusMaker.success)
        .json(successMessage(statusMaker.success, apimessages.updated, result.data));
    }

    return res
      .status(statusMaker.created)
      .json(successMessage(statusMaker.created, apimessages.created, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

// Step 1 — frontend calls this (authenticated) to get the Shopify consent-screen URL.
export const getShopifyInstallUrl = async (req, res) => {
  try {
    const { domainName, clientId, clientSecret } = req.body;
    const brandId = req.user?.brandId;
    const parentId = req.user?.parentId;

    const result = IntegrationService.getShopifyInstallUrl({ domainName, clientId, clientSecret, brandId, parentId });
    if (result.error) {
      return res
        .status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }

    return res
      .status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Install URL generated', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

// Step 2 — PUBLIC route. Shopify redirects the merchant's browser here
// directly (no Authorization header available), so this cannot use `authenticate`.
// Brand identity travels through the encrypted `state` param instead.
export const shopifyOAuthCallback = async (req, res) => {
  const { code, state, shop } = req.query;
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');

  const result = await IntegrationService.handleShopifyOAuthCallback({ code, state, shop });

  const payloadForClient = result.error
    ? { type: 'shopify-oauth-result', success: false, message: result.error }
    : { type: 'shopify-oauth-result', success: true, integration: result.data };

  // This popup posts the result back to the tab that opened it, then closes itself.
  // If there's no opener (e.g. someone opened this URL directly), fall back to a redirect.
  res.set('Content-Type', 'text/html');
  return res.send(`<!DOCTYPE html>
<html>
<body style="font-family: -apple-system, sans-serif; padding: 48px 24px; text-align: center; color: #333;">
  <p>${result.error ? 'Connection failed — you can close this window.' : 'Shopify connected — you can close this window.'}</p>
  <script>
    (function () {
      var payload = ${JSON.stringify(payloadForClient)};
      var frontendUrl = ${JSON.stringify(frontendUrl)};
      if (window.opener) {
        window.opener.postMessage(payload, frontendUrl);
        window.close();
      } else {
        window.location.href = frontendUrl + '/integrations?shopify=' + (payload.success ? 'connected' : 'error');
      }
    })();
  </script>
</body>
</html>`);
};

export const getAllIntegrations = async (req, res) => {
  try {
    const data = await IntegrationService.getAllIntegrations();
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getBrandIntegrations = async (req, res) => {
  try {
    const brandId = req.user?.brandId;
    if (!brandId) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: 'brandId not found in token' }));
    }

    const result = await IntegrationService.getIntegrationsByBrandIdAll({ brandId });
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Integrations fetched successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getIntegrationById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: apimessages.missing }));

    const data = await IntegrationService.getIntegrationById(id);
    if (!data) return res.status(statusMaker.notFound).json(errorMessage(statusMaker.notFound, { message: apimessages.notFound }));

    // Security check: ENS and Super Admin only access their own brand
    if (req.user?.brandId && data.brandId !== req.user.brandId) {
      return res.status(statusMaker.unauthorized).json(errorMessage(statusMaker.unauthorized, { message: 'Access denied: this integration does not belong to your brand' }));
    }

    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const updateIntegration = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: apimessages.missing }));
    }

    const result = await IntegrationService.updateIntegration(id, req.body, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }

    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.updated, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const deleteIntegration = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: apimessages.missing }));
    }

    const result = await IntegrationService.deleteIntegration(id, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }

    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.deleted));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const productSyncShopifyToDb = async (req, res) => {
  try {
    await IntegrationService.validateSyncPayload(req.body, req.user);

    // Trigger full sync asynchronously in background without blocking response
    IntegrationService.productSyncShopifyToDb(req.body, req.user)
      .then((result) => {
        console.log('📦 Background full sync completed successfully:', result?.data?.jobs);
      })
      .catch((err) => {
        console.error('❌ Background full sync failed:', err.message);
      });

    const now = new Date();

    return res.status(statusMaker.success).json(
      successMessage(statusMaker.success, 'Products queued successfully', {
        syncStatus: 'initiated',
        lastSyncedAt: now,
      })
    );
  } catch (err) {
    console.error('❌ Sync Error:', err.message);
    const status = err.message.includes('required') ? statusMaker.badRequest : statusMaker.internalError;
    return res.status(status).json(
      errorMessage(status, err.message || 'Failed to sync products')
    );
  }
};

export const syncCustomers = async (req, res) => {
  try {
    await IntegrationService.validateSyncPayload(req.body, req.user);

    // Trigger customer sync asynchronously in background
    IntegrationService.syncCustomersFromShopify(req.body, req.user)
      .then((result) => {
        console.log(`👥 Background customer sync completed: ${result.count} queued`);
      })
      .catch((err) => {
        console.error('❌ Background customer sync failed:', err.message);
      });

    const now = new Date();

    return res.status(statusMaker.success).json(
      successMessage(statusMaker.success, 'Customers queued successfully', {
        syncStatus: 'initiated',
        lastSyncedAt: now,
      })
    );
  } catch (err) {
    console.error('❌ Customer Sync Error:', err.message);
    const status = err.message.includes('required') ? statusMaker.badRequest : statusMaker.internalError;
    return res.status(status).json(
      errorMessage(status, err.message || 'Failed to sync customers')
    );
  }
};

export const syncOrders = async (req, res) => {
  try {
    await IntegrationService.validateSyncPayload(req.body, req.user);

    // Trigger order sync asynchronously in background
    IntegrationService.syncOrdersFromShopify(req.body, req.user)
      .then((result) => {
        console.log(`🛒 Background order sync completed: ${result.count} queued`);
      })
      .catch((err) => {
        console.error('❌ Background order sync failed:', err.message);
      });

    const now = new Date();

    return res.status(statusMaker.success).json(
      successMessage(statusMaker.success, 'Orders queued successfully', {
        syncStatus: 'initiated',
        lastSyncedAt: now,
      })
    );
  } catch (err) {
    console.error('❌ Order Sync Error:', err.message);
    const status = err.message.includes('required') ? statusMaker.badRequest : statusMaker.internalError;
    return res.status(status).json(
      errorMessage(status, err.message || 'Failed to sync orders')
    );
  }
};

export const getProducts = async (req, res) => {
  try {
    const result = await IntegrationService.getAllProducts(req.query, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const searchProducts = async (req, res) => {
  try {
    const result = await IntegrationService.searchProducts(req.query, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getProductDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await IntegrationService.getProductDetails(id, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getProductDetailsByVariantId = async (req, res) => {
  try {
    const { variantId } = req.params;
    if (!variantId) {
      return res.status(statusMaker.badRequest).json(errorMessage(statusMaker.badRequest, { message: 'variantId parameter is required' }));
    }
    const result = await IntegrationService.getProductDetailsByVariantId(variantId);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest).json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }
    return res.status(statusMaker.success).json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};


export const addProducts = async (req, res) => {
  try {
    // Accepts: JSON array, { products: [...] }, or single product object
    // Content-Type: application/json — express.json() already parses req.body
    const payload = req.body;

    const result = await IntegrationService.addProducts(payload, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Products added successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const addSingleProduct = async (req, res) => {

  try {
    const body = { ...req.body };

    // Parse vendorDetails if it's a stringified JSON
    if (typeof body.vendorDetails === 'string') {
      try {
        body.vendorDetails = JSON.parse(body.vendorDetails);
      } catch (e) {
        // Leave as is
      }
    }

    // Parse tags if it's a stringified JSON or comma-separated
    if (typeof body.tags === 'string') {
      try {
        body.tags = JSON.parse(body.tags);
      } catch (e) {
        if (body.tags.trim()) {
          body.tags = body.tags.split(',').map(t => t.trim());
        } else {
          body.tags = [];
        }
      }
    }

    // ── Parse variants ─────────────────────────────────────────────────────────
    // busboy (multer's internal parser) pre-parses bracket notation:
    //   variants[0][sku]=value  →  req.body.variants = { '0': { sku: 'value' } }
    // So we check for this pre-parsed structure first, then fall back to flat-key regex.

    if (req.body.variants && typeof req.body.variants === 'object') {
      const raw = req.body.variants;
      if (Array.isArray(raw)) {
        // already an array
        body.variants = raw;
      } else {
        // object with numeric string keys: { '0': { ... }, '1': { ... } }
        body.variants = Object.keys(raw)
          .sort((a, b) => Number(a) - Number(b))
          .map(k => raw[k]);
      }
    } else {
      // Fallback: flat key regex parsing (e.g. 'variants[0][sku]' as literal key)
      const variants = [];
      Object.keys(req.body).forEach((key) => {
        const match = key.match(/^variants\[(\d+)\]\[([^\]]+)\]/);
        if (match) {
          const index = parseInt(match[1]);
          const field = match[2];
          if (!variants[index]) variants[index] = {};
          let value = req.body[key];
          if (field === 'inventory_quantity') value = Number(value) || 0;
          variants[index][field] = value;
        }
      });
      body.variants = variants.filter(Boolean);
    }
    // ──────────────────────────────────────────────────────────────────────────


    // Map files
    const productFiles = [];
    const variantFilesMap = {}; // index -> array of files

    if (req.files && Array.isArray(req.files)) {
      req.files.forEach((file) => {
        if (file.fieldname.startsWith('productImages')) {
          productFiles.push(file);
        } else {
          const match = file.fieldname.match(/^variants\[(\d+)\]\[images\]/);
          if (match) {
            const index = parseInt(match[1]);
            if (!variantFilesMap[index]) {
              variantFilesMap[index] = [];
            }
            variantFilesMap[index].push(file);
          }
        }
      });
    }

    const result = await IntegrationService.addSingleProduct(body, productFiles, variantFilesMap, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }
    return res.status(statusMaker.created)
      .json(successMessage(statusMaker.created, 'Product added successfully', result.data));
  } catch (error) {
    console.error('Controller Error in addSingleProduct:', error);
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const updateProduct = async (req, res) => {
  try {
    const { productId } = req.params;
    const body = { ...req.body };

    // Parse vendorDetails if it's a stringified JSON
    if (typeof body.vendorDetails === 'string') {
      try {
        body.vendorDetails = JSON.parse(body.vendorDetails);
      } catch (e) {
        // Leave as is
      }
    }

    // Parse tags if it's a stringified JSON or comma-separated
    if (typeof body.tags === 'string') {
      try {
        body.tags = JSON.parse(body.tags);
      } catch (e) {
        if (body.tags.trim()) {
          body.tags = body.tags.split(',').map(t => t.trim());
        } else {
          body.tags = [];
        }
      }
    }

    // Parse deleteVariantIds if it's a stringified JSON or comma-separated
    if (typeof body.deleteVariantIds === 'string') {
      try {
        body.deleteVariantIds = JSON.parse(body.deleteVariantIds);
      } catch (e) {
        if (body.deleteVariantIds.trim()) {
          body.deleteVariantIds = body.deleteVariantIds.split(',').map(t => t.trim());
        } else {
          body.deleteVariantIds = [];
        }
      }
    }

    // ── Detect if variants were explicitly sent (important for list-based deletion logic)
    const variantsExplicitlySent = req.body && Object.prototype.hasOwnProperty.call(req.body, 'variants');

    // Parse variants (busboy pre-parsed nested object or flat-key fallback)
    if (req.body.variants && typeof req.body.variants === 'object') {
      const raw = req.body.variants;
      if (Array.isArray(raw)) {
        body.variants = raw;
      } else {
        body.variants = Object.keys(raw)
          .sort((a, b) => Number(a) - Number(b))
          .map(k => raw[k]);
      }
    } else if (typeof req.body.variants === 'string') {
      try {
        body.variants = JSON.parse(req.body.variants);
      } catch (e) {
        body.variants = [];
      }
    } else if (variantsExplicitlySent) {
      // Variants field was sent but it's empty or null → treat as empty array
      body.variants = [];
    } else {
      // Variants were NOT sent → parse from flat-key format if present
      const variants = [];
      Object.keys(req.body).forEach((key) => {
        const match = key.match(/^variants\[(\d+)\]\[([^\]]+)\]/);
        if (match) {
          const index = parseInt(match[1]);
          const field = match[2];
          if (!variants[index]) variants[index] = {};
          let value = req.body[key];
          if (field === 'inventory_quantity') value = Number(value) || 0;
          variants[index][field] = value;
        }
      });
      // ✅ Only include variants that actually have data (non-empty objects)
      body.variants = variants.filter(v => v && Object.keys(v).length > 0);
    }

    // Pass intent flag to service: tells it whether variants were explicitly provided
    body._variantsExplicitlySent = variantsExplicitlySent;

    // Map files
    const productFiles = [];
    const variantFilesMap = {};

    // Detect if user sent productImages form field (even if empty/no files)
    const userSentProductImages = (req.body && Object.prototype.hasOwnProperty.call(req.body, 'productImages')) ||
                                  (req.files && req.files.some(f => f.fieldname.startsWith('productImages')));

    if (req.files && Array.isArray(req.files)) {
      req.files.forEach((file) => {
        if (file.fieldname.startsWith('productImages') || file.fieldname === 'image' || file.fieldname === 'productImage') {
          productFiles.push(file);
        } else {
          const match = file.fieldname.match(/^variants\[(\d+)\]\[images\]/);
          if (match) {
            const index = parseInt(match[1]);
            if (!variantFilesMap[index]) {
              variantFilesMap[index] = [];
            }
            variantFilesMap[index].push(file);
          }
        }
      });
    }

    // If user sent productImages form field but no files uploaded, treat as "clear images"
    if (userSentProductImages && productFiles.length === 0) {
      body.images = [];
    }

    // Detect which variants explicitly sent images field
    const variantImageIntentMap = {};
    Object.keys(req.body).forEach((key) => {
      const match = key.match(/^variants\[(\d+)\]\[images\]/);
      if (match) {
        const variantIndex = parseInt(match[1]);
        variantImageIntentMap[variantIndex] = true;
      }
    });

    // For each variant that explicitly sent images field but no files, set empty array
    if (body.variants && Array.isArray(body.variants)) {
      body.variants.forEach((v, idx) => {
        if (variantImageIntentMap[idx] && (!variantFilesMap[idx] || variantFilesMap[idx].length === 0)) {
          v.images = [];
        }
      });
    }

    const result = await IntegrationService.updateSingleProduct(productId, body, productFiles, variantFilesMap, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Product updated successfully', result.data));
  } catch (error) {
    console.error('Controller Error in updateProduct:', error);
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const updateAutoSyncSettings = async (req, res) => {
  try {
    const result = await IntegrationService.updateAutoSyncSettings(req.body, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Auto sync settings updated successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getSyncStatus = async (req, res) => {
  try {
    const brandId = req.user?.brandId;
    const result = await IntegrationService.getSyncStatusByBrand(brandId);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(errorMessage(result.status || statusMaker.badRequest, { message: result.error }));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Sync status retrieved successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};