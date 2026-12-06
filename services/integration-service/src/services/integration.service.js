import { Op } from "sequelize";
import crypto from "crypto";
import axios from "axios";
import Integration from "../../../../shared/models/integration.js";
import {
  Product,
  ProductVariant,
  Customer,
  Order,
  OrderItem,
  sequelize,
} from "../../../../shared/models/index.js";
import { apimessages } from "../../../../shared/helpers/message.js";
import { statusMaker } from "../../../../shared/helpers/statusMaker.js";
import { getRedisClient } from "../../../../shared/utils/redisClient.js";
import { sendToQueue, QUEUES } from "../helper/rabbitmq.js";
import cloudinary, { uploadToCloudinary } from "../config/cloudinary.js";

const CACHE_TTL = 60;

async function uploadImage(file, folder = "products") {
  try {
    const result = await uploadToCloudinary(file.buffer, folder);
    return {
      url: result.secure_url || result.url,
      public_id: result.public_id || null,
    };
  } catch (cloudErr) {
    console.error("[Cloudinary Upload Error]", cloudErr?.message || cloudErr);
    throw new Error(
      `Failed to upload image "${file.originalname || "file"}": ${cloudErr?.message || "Cloudinary upload failed"}`,
    );
  }
}

export class IntegrationService {
  static async fetchShopifyBrandDetails(cleanDomain, integrationToken) {
    try {
      const query = `
      query ShopInfo {
        shop {
          id
          name
          myshopifyDomain
          contactEmail
          shopOwnerName

          plan {
            displayName
            partnerDevelopment
            shopifyPlus
          }

          billingAddress {
            company
            address1
            city
            province
            country
            zip
            phone
          }

          primaryDomain {
            url
          }

          currencyCode
        }
      }
      `;

      const response = await axios.post(
        `https://${cleanDomain}/admin/api/2024-01/graphql.json`,
        { query },
        {
          headers: {
            "X-Shopify-Access-Token": integrationToken,
            "Content-Type": "application/json",
          },
        },
      );

      if (response.data?.errors?.length) {
        console.error("Shopify GraphQL response errors:", response.data.errors);
        return {
          error: `Shopify GraphQL error: ${response.data.errors[0]?.message || "Query failed"}`,
          status: statusMaker.badRequest,
        };
      }

      if (response.data?.data?.shop) {
        return { brandDetails: response.data.data.shop };
      } else {
        return {
          error:
            "Failed to retrieve shop details from Shopify. Please check your credentials.",
          status: statusMaker.badRequest,
        };
      }
    } catch (error) {
      console.error("Failed to fetch Shopify shop info:", error.message);
      const errorMsg =
        error.response?.data?.errors?.[0]?.message ||
        error.response?.data?.error ||
        error.message;
      return {
        error: `Failed to authenticate or fetch Shopify details: ${typeof errorMsg === "object" ? JSON.stringify(errorMsg) : errorMsg}`,
        status: statusMaker.badRequest,
      };
    }
  }

  // ── Shopify OAuth (Authorization Code grant) ──────────────────────────────
  // client_credentials often returns a plain 400 for regular custom apps —
  // Shopify expects the standard redirect-based Authorization Code flow.
  // We encrypt (not just sign) the short-lived "state" payload since it
  // carries the brand's Client Secret through the browser redirect.
  static _oauthStateKey() {
    return crypto
      .createHash("sha256")
      .update(process.env.JWT_SECRET || "inficonnect-oauth")
      .digest();
  }

  static encryptOAuthState(payload) {
    const key = IntegrationService._oauthStateKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const enc = Buffer.concat([
      cipher.update(JSON.stringify(payload), "utf8"),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, enc]).toString("base64url");
  }

  static decryptOAuthState(token) {
    const key = IntegrationService._oauthStateKey();
    const buf = Buffer.from(token, "base64url");
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
    return JSON.parse(dec.toString("utf8"));
  }

  // Step 1 — build the Shopify consent-screen URL the browser should visit.
  static getShopifyInstallUrl({
    domainName,
    clientId,
    clientSecret,
    brandId,
    parentId,
  }) {
    if (!domainName || !clientId || !clientSecret || !brandId) {
      return { error: apimessages.missing, status: statusMaker.badRequest };
    }

    const cleanDomain = domainName
      .replace(/^(https?:\/\/)/, "")
      .replace(/\/+$/, "");
    const redirectBase = process.env.SHOPIFY_OAUTH_REDIRECT_BASE_URL;
    if (!redirectBase) {
      return {
        error:
          "SHOPIFY_OAUTH_REDIRECT_BASE_URL is not configured on the server.",
        status: statusMaker.internalError,
      };
    }
    const redirectUri = `${redirectBase.replace(/\/+$/, "")}/api/integrations/shopify/oauth/callback`;
    const scope = "read_products,write_products";

    const state = IntegrationService.encryptOAuthState({
      domainName: cleanDomain,
      clientId,
      clientSecret,
      brandId,
      parentId: parentId || null,
      exp: Date.now() + 10 * 60 * 1000, // 10 minutes to complete the consent flow
    });

    const url =
      `https://${cleanDomain}/admin/oauth/authorize` +
      `?client_id=${encodeURIComponent(clientId)}` +
      `&scope=${encodeURIComponent(scope)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&state=${encodeURIComponent(state)}`;

    return { data: { url } };
  }

  // Step 2 — Shopify redirects the browser back here with ?code&state&shop.
  // Exchange the code for an offline access token (does not expire) and
  // save the integration using the brand info we embedded in `state`.
  static async handleShopifyOAuthCallback({ code, state, shop }) {
    let payload;
    try {
      payload = IntegrationService.decryptOAuthState(state);
    } catch (e) {
      return {
        error:
          "Invalid or tampered connection request. Please try connecting again.",
        status: statusMaker.badRequest,
      };
    }

    if (!payload || !payload.exp || payload.exp < Date.now()) {
      return {
        error: "This connection attempt expired. Please try connecting again.",
        status: statusMaker.badRequest,
      };
    }

    const cleanShop = (shop || "")
      .replace(/^(https?:\/\/)/, "")
      .replace(/\/+$/, "");
    if (cleanShop && cleanShop !== payload.domainName) {
      return {
        error: "Shop domain mismatch. Please try connecting again.",
        status: statusMaker.badRequest,
      };
    }

    if (!code) {
      return {
        error: "Missing authorization code from Shopify.",
        status: statusMaker.badRequest,
      };
    }

    try {
      const tokenRes = await axios.post(
        `https://${payload.domainName}/admin/oauth/access_token`,
        {
          client_id: payload.clientId,
          client_secret: payload.clientSecret,
          code,
        },
        { headers: { "Content-Type": "application/json" } },
      );

      const accessToken = tokenRes.data?.access_token;
      if (!accessToken) {
        return {
          error: "Shopify did not return an access token.",
          status: statusMaker.badRequest,
        };
      }

      // ONE BRAND = ONE INTEGRATION RECORD — look up by brandId only (not
      // brandId+domainName), so reconnecting the same brand always updates
      // its single existing row, even if the store domain changed.
      const existing = await Integration.findOne({
        where: { brandId: payload.brandId },
      });
      if (existing) {
        return IntegrationService.updateIntegration(
          existing.id,
          {
            domainName: payload.domainName,
            token: accessToken,
            status: "active",
          },
          { brandId: payload.brandId },
        );
      }
      return IntegrationService.createIntegration(
        {
          domainName: payload.domainName,
          token: accessToken,
          platform: "Shopify",
        },
        { brandId: payload.brandId, parentId: payload.parentId },
      );
    } catch (error) {
      const errMsg =
        error.response?.data?.error_description ||
        error.response?.data?.error ||
        error.message;
      return {
        error: `Failed to complete Shopify connection: ${typeof errMsg === "object" ? JSON.stringify(errMsg) : errMsg}`,
        status: statusMaker.badRequest,
      };
    }
  }

  static async createIntegration(payload, user) {
    const { domainName, token: integrationToken, platform } = payload;
    const brandId = user?.brandId;
    const parentId = user?.parentId;

    if (!brandId || !domainName || !integrationToken) {
      return { error: apimessages.missing, status: statusMaker.badRequest };
    }

    const cleanDomain = domainName
      .replace(/^(https?:\/\/)/, "")
      .replace(/\/+$/, "");

    let brandDetails = null;

    if (!platform || platform.toLowerCase() === "shopify") {
      const shopRes = await IntegrationService.fetchShopifyBrandDetails(
        cleanDomain,
        integrationToken,
      );
      if (shopRes.error) return shopRes;
      brandDetails = shopRes.brandDetails;
    }

    // ONE BRAND = ONE INTEGRATION RECORD — a brand reconnecting (same or a
    // different store domain, old manual-token flow or new OAuth flow) must
    // update its single existing row instead of creating a duplicate.
    const existingIntegration = await Integration.findOne({
      where: { brandId },
    });
    if (existingIntegration) {
      await existingIntegration.update({
        parentId: parentId || existingIntegration.parentId,
        domainName: cleanDomain,
        token: integrationToken,
        platform: platform || "Shopify",
        brandDetails,
        status: "active",
      });

      const cacheKey = `integration:item:${existingIntegration.id}`;
      const redisClient = await getRedisClient();
      await redisClient.del(cacheKey);

      const { token, ...safeData } = existingIntegration.toJSON();
      return { data: safeData, created: false };
    }

    try {
      const integration = await Integration.create({
        brandId,
        parentId: parentId || null,
        domainName: cleanDomain,
        token: integrationToken,
        platform: platform || "Shopify",
        brandDetails,
      });

      const { token, ...safeData } = integration.toJSON();
      return { data: safeData, created: true };
    } catch (err) {
      // Two concurrent requests for a brand with no existing row yet (e.g. a
      // duplicate OAuth callback firing twice) can both pass the findOne
      // check above and both hit create — the DB's unique brandId index
      // rejects the loser. Fall back to updating the winner's row instead of
      // surfacing a 500, so the brand still ends up with exactly one row.
      if (err.name !== "SequelizeUniqueConstraintError") throw err;

      const winner = await Integration.findOne({ where: { brandId } });
      if (!winner) throw err;

      await winner.update({
        domainName: cleanDomain,
        token: integrationToken,
        platform: platform || "Shopify",
        brandDetails,
        status: "active",
      });

      const cacheKey = `integration:item:${winner.id}`;
      const redisClient = await getRedisClient();
      await redisClient.del(cacheKey);

      const { token, ...safeData } = winner.toJSON();
      return { data: safeData, created: false };
    }
  }

  static async getAllIntegrations() {
    const integrations = await Integration.findAll({
      order: [["createdAt", "DESC"]],
    });
    return integrations.map((item) => {
      const { token, ...safeData } = item.toJSON();
      return safeData;
    });
  }

  static async getIntegrationsByBrandIdAll(user) {
    const brandId = user?.brandId;
    if (!brandId) {
      return { error: "brandId is required", status: 400 };
    }
    const rows = await Integration.findAll({
      where: { brandId },
      order: [["createdAt", "DESC"]],
    });

    const safeRows = rows.map((item) => {
      const { token, ...safeData } = item.toJSON();
      return safeData;
    });

    // Brand can have only ONE integration (unique constraint on brandId at DB level)
    // So totalCount is always 0 or 1, never filtered
    return { data: { integrations: safeRows, totalCount: safeRows.length } };
  }

  static async getIntegrationById(id) {
    const cacheKey = `integration:item:${id}`;
    const redisClient = await getRedisClient();
    const cached = await redisClient.get(cacheKey);
    if (cached) {
      console.log(`Cache [${cacheKey}]: ✅ HIT (Redis)`);
      return JSON.parse(cached);
    }

    console.log(`Cache [${cacheKey}]: ❌ MISS (DB)`);
    const integration = await Integration.findByPk(id);
    if (integration) {
      const { token, ...safeData } = integration.toJSON();
      const maskedToken = token
        ? token.length > 8
          ? `${token.slice(0, 6)}${"•".repeat(Math.max(token.length - 10, 6))}${token.slice(-4)}`
          : "••••••••"
        : null;
      const responseData = { ...safeData, maskedToken, isInstalled: true };
      await redisClient.setEx(
        cacheKey,
        CACHE_TTL,
        JSON.stringify(responseData),
      );
      return responseData;
    }
    return null;
  }

  static async updateIntegration(id, payload, user) {
    const { domainName, token, platform, status } = payload;
    const brandId = user?.brandId;

    if (status && !["active", "inactive"].includes(status.toLowerCase())) {
      return {
        error: "Status must be either 'active' or 'inactive'",
        status: statusMaker.badRequest,
      };
    }

    const integration = await Integration.findOne({
      where: { id, ...(brandId && { brandId }) },
    });
    if (!integration) {
      return { error: apimessages.notFound, status: statusMaker.notFound };
    }

    let cleanDomain = undefined;
    if (domainName) {
      cleanDomain = domainName
        .replace(/^(https?:\/\/)/, "")
        .replace(/\/+$/, "");
    }

    const isDomainChanged =
      cleanDomain &&
      cleanDomain.toLowerCase() !==
        (integration.domainName || "").toLowerCase();

    if (isDomainChanged && !token) {
      return {
        error: "domainName and token must be updated together.",
        status: statusMaker.badRequest,
      };
    }

    if (isDomainChanged) {
      const targetBrandId = integration.brandId || brandId;
      const existing = await Integration.findOne({
        where: {
          domainName: cleanDomain,
          id: { [Op.ne]: id },
          ...(targetBrandId && { brandId: targetBrandId }),
        },
      });
      if (existing) {
        return {
          error: apimessages.alreadyExists,
          status: statusMaker.conflict,
        };
      }
    }

    let newBrandDetails = undefined;
    const effectivePlatform = (
      platform ||
      integration.platform ||
      "Shopify"
    ).toLowerCase();

    // Refresh brandDetails from Shopify if credentials (domainName and token) are updated
    if (domainName && token && effectivePlatform === 'shopify') {
      const shopRes = await IntegrationService.fetchShopifyBrandDetails(cleanDomain, token);
      if (shopRes.error) return shopRes;
      newBrandDetails = shopRes.brandDetails;
    }

    await Integration.update(
      {
        ...(cleanDomain && { domainName: cleanDomain }),
        ...(token && { token }),
        ...(platform && { platform }),
        ...(status && { status: status.toLowerCase() }),
        ...(newBrandDetails && { brandDetails: newBrandDetails }),
      },
      { where: { id } },
    );

    const updated = await Integration.findByPk(id);
    const cacheKey = `integration:item:${id}`;
    const redisClient = await getRedisClient();
    await redisClient.del(cacheKey);

    if (updated) {
      const { token: sensitiveToken, ...safeData } = updated.toJSON();
      return { data: safeData };
    }
    return { data: null };
  }

  static async deleteIntegration(id, user) {
    const brandId = user?.brandId;
    const integration = await Integration.findOne({
      where: { id, ...(brandId && { brandId }) },
    });
    if (!integration) {
      return { error: apimessages.notFound, status: statusMaker.notFound };
    }

    await Integration.destroy({ where: { id } });

    const cacheKey = `integration:item:${id}`;
    const redisClient = await getRedisClient();
    await redisClient.del(cacheKey);

    return { data: null };
  }

  static async validateSyncPayload(payload = {}, user) {
    let domainName = payload.domainName || payload.shop;
    let token = payload.token;
    let integration = null;

    const brandId = user?.brandId;

    if (!domainName || !token) {
      if (brandId) {
        integration = await Integration.findOne({
          where: { brandId, platform: "Shopify" },
        });
        if (integration) {
          domainName = integration.domainName;
          token = integration.token;
        }
      }
    }

    if (!domainName || !token) {
      throw new Error("domainName and token are required");
    }

    // Check integration status
    if (!integration) {
      const searchDomain = domainName.replace(/^https?:\/\//, "");
      integration = await Integration.findOne({
        where: { domainName: searchDomain, ...(brandId && { brandId }) },
      });
    }

    if (integration && integration.status === "inactive") {
      throw new Error("Integration is inactive. Syncing is disabled.");
    }

    return { domainName, token, integration };
  }

  static async syncProductsFromShopify(payload, user) {
    const { domainName, token, integration } = await this.validateSyncPayload(
      payload,
      user,
    );

    // Update lastSyncedAt and fetch fresh brandDetails at the start of sync
    if (integration) {
      // Fetch fresh brand details from Shopify
      let freshBrandDetails = null;
      try {
        const brandRes = await this.fetchShopifyBrandDetails(domainName, token);
        if (!brandRes.error) {
          freshBrandDetails = brandRes.brandDetails;
        }
      } catch (brandErr) {
        console.warn("[Sync] Failed to fetch fresh brand details:", brandErr.message);
      }

      // Update integration with fresh data (single update call)
      const updateData = { lastSyncedAt: new Date() };
      if (freshBrandDetails) {
        updateData.brandDetails = freshBrandDetails;
      }

      await Integration.update(updateData, { where: { id: integration.id } });

      // Invalidate Redis integration cache so status API gets fresh DB values
      try {
        const cacheKey = `integration:item:${integration.id}`;
        const redisClient = await getRedisClient();
        await redisClient.del(cacheKey);
      } catch (cacheErr) {
        console.error(
          "[Sync] Failed to invalidate integration cache:",
          cacheErr.message,
        );
      }
    }

    // Ensure shop url has https://
    let shopUrl = domainName;
    if (!shopUrl.startsWith("http://") && !shopUrl.startsWith("https://")) {
      shopUrl = `https://${shopUrl}`;
    }

    const ACCESS_TOKEN = token;
    const API_VERSION = "2024-01";

    let url = `${shopUrl}/admin/api/${API_VERSION}/products.json?limit=250`;
    let totalProducts = 0;
    let failedProducts = [];

    while (url) {
      const response = await axios.get(url, {
        headers: {
          "X-Shopify-Access-Token": ACCESS_TOKEN,
        },
      });

      const products = response.data.products;

      for (let item of products) {
        if (!item || typeof item !== "object") continue;

        try {
          // Clean description
          const cleanDescription = item.body_html
            ? item.body_html
                .replace(/<[^>]*>/g, "")
                .replace(/\s+/g, " ")
                .trim()
            : "N/A";

          // Variant image mapping
          const variants = Array.isArray(item.variants)
            ? item.variants.map((variant) => {
                const imageSrc = Array.isArray(item.images)
                  ? item.images.find((img) => img.id === variant.image_id)?.src
                  : null;

                return {
                  barcode: String(variant?.barcode || "N/A"),
                  id: String(variant?.id || "N/A"),
                  title: item?.title || "N/A",
                  size: variant?.option1 || "N/A",
                  sku: variant?.sku || "N/A",
                  price: variant?.price || "N/A",
                  mrp: variant?.compare_at_price || "N/A",
                  image: imageSrc || item.images?.[0]?.src || "N/A",
                  images: imageSrc ? [{ src: imageSrc }] : [],
                  description: cleanDescription,

                  inventory_item_id: String(variant?.inventory_item_id || ""),

                  inventory_quantity: variant?.inventory_quantity || 0,

                  inventory_policy: variant?.inventory_policy || null,

                  inventory_management: variant?.inventory_management || null,
                };
              })
            : [];

          const totalInventory = variants.reduce(
            (sum, variant) => sum + (variant.inventory_quantity || 0),
            0,
          );

          const brandId = user?.brandId;

          // Final product object
          const productData = {
            brandId,
            product_id: item.id ? String(item.id) : "N/A",
            title: item.title || "N/A",
            body_html: cleanDescription,
            vendorDetails: {
              vendorObjId: "",
              vendorId: "",
              vendorName: item.vendor || "",
            },
            product_type: item.product_type || null,
            handle: item.handle || "N/A",
            status: item.status || "N/A",
            tags: item.tags
              ? typeof item.tags === "string"
                ? item.tags.split(",").map((t) => t.trim())
                : item.tags
              : [],
            variants: variants,
            images: item.images || [],
            image: item.images?.[0]?.src || null,
            inventory_quantity: totalInventory,
            inventory_status: totalInventory > 0 ? "in_stock" : "out_of_stock",
          };

          // Send to RabbitMQ queue 'product-syncing'
          await sendToQueue(QUEUES.PRODUCT, productData);

          console.log(`📦 Queued product: ${productData.product_id}`);
          totalProducts++;
        } catch (itemErr) {
          const productId = item.id ? String(item.id) : "unknown";
          console.error(`❌ Failed to queue product ${productId}:`, itemErr.message);
          failedProducts.push({
            id: productId,
            title: item.title || "N/A",
            reason: itemErr.message || "Unknown error while queueing product",
          });
        }
      }

      // Pagination handling
      const linkHeader = response.headers.link;
      if (linkHeader && linkHeader.includes('rel="next"')) {
        const nextLink = linkHeader
          .split(",")
          .find((l) => l.includes('rel="next"'))
          ?.match(/<(.*)>/)?.[1];

        url = nextLink;
      } else {
        url = null;
      }
    }

    return { total: totalProducts, count: totalProducts, failed: failedProducts.length, failedProducts };
  }

  static async saveProductToDb(productData) {
    const transaction = await sequelize.transaction();
    try {
      const {
        brandId,
        product_id,
        title,
        body_html,
        vendorDetails,
        product_type,
        handle,
        status,
        tags,
        images,
        image,
        variants,
        inventory_quantity,
        inventory_status,
      } = productData;

      // Validate and sanitize JSONB fields
      const sanitizeJsonField = (value, defaultValue = null) => {
        if (value === null || value === undefined) return defaultValue;
        if (typeof value === 'string') {
          try {
            return JSON.parse(value);
          } catch {
            return defaultValue; // If invalid JSON string, use default
          }
        }
        if (typeof value === 'object') {
          try {
            JSON.stringify(value); // Test if it's valid JSON-serializable
            return value;
          } catch {
            return defaultValue;
          }
        }
        return defaultValue;
      };

      const sanitizedVendorDetails = sanitizeJsonField(vendorDetails, null);
      const sanitizedTags = sanitizeJsonField(tags, []);
      const sanitizedImages = sanitizeJsonField(images, []);
      const sanitizedImage = sanitizeJsonField(image, null);

      // console.log(`[Debug] Product ${product_id} - sanitizedVendorDetails:`, sanitizedVendorDetails);
      // console.log(`[Debug] Product ${product_id} - sanitizedTags:`, sanitizedTags);
      // console.log(`[Debug] Product ${product_id} - sanitizedImages:`, sanitizedImages);
      // console.log(`[Debug] Product ${product_id} - sanitizedImage:`, sanitizedImage);

      // Check if images contains any circular references or non-serializable data
      try {
        JSON.stringify(sanitizedImages);
        // console.log(`[Debug] Product ${product_id} - JSON.stringify(sanitizedImages) SUCCESS`);
      } catch (e) {
        console.error(`[Debug] Product ${product_id} - JSON.stringify(sanitizedImages) FAILED:`, e.message);
        return; // Skip this product
      }

      // Find or create/update Product by its string product_id
      let product = await Product.findOne({
        where: { product_id, brandId },
        transaction,
      });

      if (product) {
        // console.log(`[Debug] Product ${product_id} - About to UPDATE existing product`);
        try {
          await product.update(
            {
              brandId,
              title,
              body_html,
              vendorDetails: sanitizedVendorDetails,
              product_type,
              handle,
              status,
              tags: sanitizedTags,
              images: sanitizedImages,
              image: sanitizedImage,
              platform: "shopify",
              inventory_quantity,
              inventory_status,
            },
            { transaction },
          );
          // console.log(`[Debug] Product ${product_id} - UPDATE SUCCESS ✅`);
        } catch (updateErr) {
          console.error(`[Debug] Product ${product_id} - UPDATE FAILED:`, updateErr.message);
          console.error(`[Debug] Product ${product_id} - Trying to identify which field caused error...`);
          throw updateErr;
        }
      } else {
        // console.log(`[Debug] Product ${product_id} - About to CREATE new product`);
        // console.log(`[Debug] Product ${product_id} - Payload:`, {
        //   brandId,
        //   product_id,
        //   handle,
        //   vendorDetails: JSON.stringify(sanitizedVendorDetails),
        //   tags: JSON.stringify(sanitizedTags),
        //   images: JSON.stringify(sanitizedImages),
        // });
        product = await Product.create(
          {
            brandId,
            product_id,
            title,
            body_html,
            vendorDetails: sanitizedVendorDetails,
            product_type,
            handle,
            status,
            tags: sanitizedTags,
            images: sanitizedImages,
            image: sanitizedImage,
            platform: "shopify",

            inventory_quantity,
            inventory_status,
          },
          { transaction },
        );
      }

      // Upsert Variants: Update existing variants in-place (preserving DB primary key id) or create new ones
      if (Array.isArray(variants) && variants.length > 0) {
        for (const v of variants) {
          const sanitizedVariantImages = sanitizeJsonField(v.images, []);
          // console.log(`[Debug] Product ${product_id} - Variant ${v.id} - images:`, v.images);
          // console.log(`[Debug] Product ${product_id} - Variant ${v.id} - sanitizedImages:`, sanitizedVariantImages);

          const variantPayload = {
            productId: product.id,
            brandId,
            barcode: v.barcode,
            variant_id: String(v.id),
            title: v.title,
            size: v.size,
            sku: v.sku,
            price: v.price === "N/A" ? null : v.price,
            mrp: v.mrp === "N/A" ? null : v.mrp,
            image: v.image ? JSON.stringify(v.image) : null,
            images: sanitizedVariantImages,
            description: v.description,
            inventory_item_id: v.inventory_item_id,
            inventory_quantity: v.inventory_quantity,
            inventory_policy: v.inventory_policy,
            inventory_management: v.inventory_management,
          };

          const existingVariant = await ProductVariant.findOne({
            where: {
              productId: product.id,
              variant_id: String(v.id),
              brandId,
            },
            transaction,
          });

          if (existingVariant) {
            await existingVariant.update(variantPayload, { transaction });
          } else {
            await ProductVariant.create(variantPayload, { transaction });
          }
        }
      }

      await transaction.commit();
      console.log(
        `[Queue Consumer] Successfully saved product ${product_id} to DB`,
      );
    } catch (error) {
      await transaction.rollback();
      console.error(
        `[Queue Consumer] Error saving product ${productData.product_id} to DB:`,
        error.message,
      );
      if (error.message.includes('invalid input syntax for type json')) {
        console.error('[Queue Consumer] JSON validation error detected!');
        console.error('[Queue Consumer] Error details:', error);
        console.error('[Queue Consumer] Error SQL:', error.sql);
        console.error('[Queue Consumer] Error original:', error.original);
        console.error('[Queue Consumer] Product data:', JSON.stringify({
          product_id,
          vendorDetails: sanitizedVendorDetails,
          tags: sanitizedTags,
          images: sanitizedImages,
        }, null, 2));
      }
      throw error; // throw error so message is retried or sent to DLQ
    }
  }

  // ─── CUSTOMER SYNC ────────────────────────────────────────────────────────
  static async syncCustomersFromShopify(payload, user) {
    const { domainName, token } = await this.validateSyncPayload(payload, user);

    let shopUrl = domainName;
    if (!shopUrl.startsWith("http://") && !shopUrl.startsWith("https://")) {
      shopUrl = `https://${shopUrl}`;
    }

    const ACCESS_TOKEN = token;
    const API_VERSION = "2024-01";

    let url = `${shopUrl}/admin/api/${API_VERSION}/customers.json?limit=250`;
    let totalCustomers = 0;
    const brandId = user?.brandId;

    while (url) {
      const response = await axios.get(url, {
        headers: {
          "X-Shopify-Access-Token": ACCESS_TOKEN,
        },
      });

      const customers = response.data.customers || [];

      for (const item of customers) {
        if (!item || typeof item !== "object") continue;

        const customerData = {
          ...item,
          brandId,
        };

        await sendToQueue(QUEUES.CUSTOMER, customerData);
        totalCustomers++;
      }

      const linkHeader = response.headers.link;
      if (linkHeader && linkHeader.includes('rel="next"')) {
        const nextLink = linkHeader
          .split(",")
          .find((l) => l.includes('rel="next"'))
          ?.match(/<(.*)>/)?.[1];

        url = nextLink;
      } else {
        url = null;
      }
    }

    return { total: totalCustomers, count: totalCustomers };
  }

  static async saveCustomerToDb(customerData) {
    const brandId = customerData.brandId;
    if (!brandId) return null;

    const shopifyCustomerId = customerData.id ? String(customerData.id) : null;
    const emailRaw = customerData.email
      ? String(customerData.email).trim().toLowerCase()
      : null;
    const isValidEmail =
      emailRaw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw);
    const email = isValidEmail ? emailRaw : null;

    const rawPhone = customerData.phone || customerData.default_address?.phone;
    const phone = rawPhone ? String(rawPhone).trim() : null;

    // Customer Matching Priority:
    // 1. brandId + shopify_customer_id
    // 2. brandId + email
    // 3. brandId + phone
    let customer = null;
    if (shopifyCustomerId) {
      customer = await Customer.findOne({
        where: { brandId, shopify_customer_id: shopifyCustomerId },
      });
    }
    if (!customer && email) {
      customer = await Customer.findOne({ where: { brandId, email } });
    }
    if (!customer && phone) {
      customer = await Customer.findOne({ where: { brandId, phone } });
    }

    const firstName = customerData.first_name
      ? String(customerData.first_name).trim()
      : "";
    const lastName = customerData.last_name
      ? String(customerData.last_name).trim()
      : "";
    const fullName =
      `${firstName} ${lastName}`.trim() ||
      customerData.name ||
      "Shopify Customer";
    const defaultAddr = customerData.default_address || {};

    const updateFields = {
      name: fullName,
      email: email || (customer ? customer.email : null),
      phone: phone || (customer ? customer.phone : null),
      shopify_customer_id:
        shopifyCustomerId || (customer ? customer.shopify_customer_id : null),
      platform: customerData.platform || "shopify",
      street: defaultAddr.address1 || null,
      city: defaultAddr.city || null,
      state: defaultAddr.province || null,
      pincode: defaultAddr.zip || null,
      companyName: defaultAddr.company || null,
      address:
        [
          defaultAddr.address1,
          defaultAddr.city,
          defaultAddr.province,
          defaultAddr.zip,
          defaultAddr.country,
        ]
          .filter(Boolean)
          .join(", ") || null,
      brandId,
      isActive: true,
    };

    try {
      if (customer) {
        await customer.update(updateFields);
        console.log(
          `[Queue Consumer] Successfully updated customer ${customer.id} (${shopifyCustomerId}) in DB`,
        );
      } else {
        customer = await Customer.create(updateFields);
        console.log(
          `[Queue Consumer] Successfully created customer ${customer.id} (${shopifyCustomerId}) in DB`,
        );
      }
    } catch (err) {
      if (
        err.name === "SequelizeUniqueConstraintError" ||
        err.name === "SequelizeValidationError"
      ) {
        const existing = await Customer.findOne({
          where: {
            brandId,
            [Op.or]: [
              shopifyCustomerId
                ? { shopify_customer_id: shopifyCustomerId }
                : null,
              email ? { email } : null,
              phone ? { phone } : null,
            ].filter(Boolean),
          },
        });
        if (existing) {
          await existing.update(updateFields);
          console.log(
            `[Queue Consumer] Successfully updated existing customer ${existing.id} after unique constraint collision`,
          );
          return existing;
        }
      }
      console.error(
        `[Queue Consumer] Error saving customer ${shopifyCustomerId} to DB:`,
        err.message,
      );
      throw err;
    }

    return customer;
  }

  // ─── ORDER SYNC ───────────────────────────────────────────────────────────
  static async syncOrdersFromShopify(payload, user) {
    const { domainName, token } = await this.validateSyncPayload(payload, user);

    let shopUrl = domainName;
    if (!shopUrl.startsWith("http://") && !shopUrl.startsWith("https://")) {
      shopUrl = `https://${shopUrl}`;
    }

    const ACCESS_TOKEN = token;
    const API_VERSION = "2024-01";

    let url = `${shopUrl}/admin/api/${API_VERSION}/orders.json?status=any&limit=250`;
    let totalOrders = 0;
    const brandId = user?.brandId;

    while (url) {
      const response = await axios.get(url, {
        headers: {
          "X-Shopify-Access-Token": ACCESS_TOKEN,
        },
      });

      const orders = response.data.orders || [];

      for (const item of orders) {
        if (!item || typeof item !== "object") continue;

        const orderData = {
          ...item,
          brandId,
        };

        await sendToQueue(QUEUES.ORDER, orderData);
        totalOrders++;
      }

      const linkHeader = response.headers.link;
      if (linkHeader && linkHeader.includes('rel="next"')) {
        const nextLink = linkHeader
          .split(",")
          .find((l) => l.includes('rel="next"'))
          ?.match(/<(.*)>/)?.[1];

        url = nextLink;
      } else {
        url = null;
      }
    }

    return { total: totalOrders, count: totalOrders };
  }

  static async saveOrderToDb(orderData) {
    const brandId = orderData.brandId;
    if (!brandId) return null;

    const shopifyOrderId = orderData.id ? String(orderData.id) : null;
    if (!shopifyOrderId) return null;

    const transaction = await sequelize.transaction();

    try {
      // 1. Resolve Customer autonomously (Never assume Customer Sync has finished)
      let customerId = null;
      let shopifyCustomerId = orderData.customer?.id
        ? String(orderData.customer.id)
        : null;

      const customerPayload = orderData.customer || {};
      const custEmail = customerPayload.email || orderData.email;
      const custPhone =
        customerPayload.phone ||
        orderData.phone ||
        customerPayload.default_address?.phone;

      if (shopifyCustomerId || custEmail || custPhone) {
        let customer = null;
        if (shopifyCustomerId) {
          customer = await Customer.findOne({
            where: { brandId, shopify_customer_id: shopifyCustomerId },
            transaction,
          });
        }
        if (!customer && custEmail) {
          const formattedEmail = String(custEmail).trim().toLowerCase();
          customer = await Customer.findOne({
            where: { brandId, email: formattedEmail },
            transaction,
          });
        }
        if (!customer && custPhone) {
          const formattedPhone = String(custPhone).trim();
          customer = await Customer.findOne({
            where: { brandId, phone: formattedPhone },
            transaction,
          });
        }

        // Create or update customer on the fly
        const firstName = customerPayload.first_name
          ? String(customerPayload.first_name).trim()
          : "";
        const lastName = customerPayload.last_name
          ? String(customerPayload.last_name).trim()
          : "";
        const fullName =
          `${firstName} ${lastName}`.trim() ||
          customerPayload.name ||
          orderData.name ||
          "Shopify Customer";
        const defaultAddr =
          customerPayload.default_address || orderData.shipping_address || {};

        const custFields = {
          name: fullName,
          email: custEmail
            ? String(custEmail).trim().toLowerCase()
            : customer
              ? customer.email
              : null,
          phone: custPhone
            ? String(custPhone).trim()
            : customer
              ? customer.phone
              : "N/A",
          shopify_customer_id:
            shopifyCustomerId ||
            (customer ? customer.shopify_customer_id : null),
          platform: customerPayload.platform || orderData.platform || "shopify",
          street: defaultAddr.address1 || null,
          city: defaultAddr.city || null,
          state: defaultAddr.province || null,
          pincode: defaultAddr.zip || null,
          companyName: defaultAddr.company || null,
          brandId,
          isActive: true,
        };

        if (customer) {
          await customer.update(custFields, { transaction });
        } else {
          customer = await Customer.create(custFields, { transaction });
        }
        customerId = customer.id;
      }

      // 2. Upsert Order
      const orderFields = {
        brandId,
        platform: orderData.platform || "shopify",
        shopify_order_id: shopifyOrderId,
        order_number: orderData.order_number
          ? String(orderData.order_number)
          : null,
        name: orderData.name || null,
        customerId,
        shopify_customer_id: shopifyCustomerId,
        email: orderData.email
          ? String(orderData.email).trim().toLowerCase()
          : null,
        phone: orderData.phone ? String(orderData.phone).trim() : null,
        currency: orderData.currency || "INR",
        total_price: orderData.total_price ? Number(orderData.total_price) : 0,
        subtotal_price: orderData.subtotal_price
          ? Number(orderData.subtotal_price)
          : 0,
        total_tax: orderData.total_tax ? Number(orderData.total_tax) : 0,
        total_discounts: orderData.total_discounts
          ? Number(orderData.total_discounts)
          : 0,
        financial_status: orderData.financial_status || null,
        fulfillment_status: orderData.fulfillment_status || null,
        processed_at: orderData.processed_at
          ? new Date(orderData.processed_at)
          : null,
        billing_address: orderData.billing_address || null,
        shipping_address: orderData.shipping_address || null,
        source_name: orderData.source_name || null,
        note: orderData.note || null,
        tags: Array.isArray(orderData.tags)
          ? orderData.tags
          : orderData.tags
            ? String(orderData.tags)
                .split(",")
                .map((t) => t.trim())
            : [],
        cancel_reason: orderData.cancel_reason || null,
        cancelled_at: orderData.cancelled_at
          ? new Date(orderData.cancelled_at)
          : null,
        raw_data: orderData,
      };

      let existingOrder = await Order.findOne({
        where: { brandId, shopify_order_id: shopifyOrderId },
        transaction,
      });

      if (existingOrder) {
        await existingOrder.update(orderFields, { transaction });
      } else {
        existingOrder = await Order.create(orderFields, { transaction });
      }

      // 3. Synchronize Line Items
      const lineItems = Array.isArray(orderData.line_items)
        ? orderData.line_items
        : [];
      const currentShopifyLineItemIds = [];

      for (const item of lineItems) {
        if (!item || !item.id) continue;
        const shopifyLineItemId = String(item.id);
        currentShopifyLineItemIds.push(shopifyLineItemId);

        // Product & Variant Resolution Priority:
        // 1. ProductVariant by variant_id
        // 2. Product by product_id
        // 3. Fallback null
        let matchedVariantId = null;
        let matchedProductId = null;

        if (item.variant_id) {
          const pv = await ProductVariant.findOne({
            where: { variant_id: String(item.variant_id), brandId },
            transaction,
          });
          if (pv) {
            matchedVariantId = pv.id;
            matchedProductId = pv.productId;
          }
        }

        if (!matchedProductId && item.product_id) {
          const prod = await Product.findOne({
            where: { product_id: String(item.product_id), brandId },
            transaction,
          });
          if (prod) {
            matchedProductId = prod.id;
          }
        }

        const itemFields = {
          orderId: existingOrder.id,
          brandId,
          platform: item.platform || orderData.platform || "shopify",
          shopify_line_item_id: shopifyLineItemId,
          productId: matchedProductId,
          product_id: item.product_id ? String(item.product_id) : null,
          variantId: matchedVariantId,
          variant_id: item.variant_id ? String(item.variant_id) : null,
          title: item.title || null,
          variant_title: item.variant_title || null,
          sku: item.sku || null,
          quantity: item.quantity ? Number(item.quantity) : 1,
          price: item.price ? Number(item.price) : 0,
          total_discount: item.total_discount ? Number(item.total_discount) : 0,
          weight: item.grams
            ? Number(item.grams)
            : item.weight
              ? Number(item.weight)
              : 0,
          vendor: item.vendor || null,
        };

        const existingItem = await OrderItem.findOne({
          where: {
            orderId: existingOrder.id,
            shopify_line_item_id: shopifyLineItemId,
          },
          transaction,
        });

        if (existingItem) {
          await existingItem.update(itemFields, { transaction });
        } else {
          await OrderItem.create(itemFields, { transaction });
        }
      }

      // Remove deleted line items no longer present in current payload
      if (currentShopifyLineItemIds.length > 0) {
        await OrderItem.destroy({
          where: {
            orderId: existingOrder.id,
            shopify_line_item_id: { [Op.notIn]: currentShopifyLineItemIds },
          },
          transaction,
        });
      }

      await transaction.commit();
      console.log(
        `[Queue Consumer] Successfully saved order ${shopifyOrderId} to DB`,
      );
      return existingOrder;
    } catch (err) {
      await transaction.rollback();
      console.error(
        `[Queue Consumer] Error saving order ${orderData.id} to DB:`,
        err.message,
      );
      throw err;
    }
  }

  // ─── UNIFIED FULL SYNC ENTRY POINT ────────────────────────────────────────
  static async productSyncShopifyToDb(payload, user) {
    const platform = payload.platform || "shopify";

    const jobs = {
      products: { status: "not_started", count: 0 },
      customers: { status: "disabled", count: 0 },
      orders: { status: "disabled", count: 0 },
    };

    // Step 1: Product Sync Enqueue
    try {
      const pRes = await this.syncProductsFromShopify(payload, user);
      const totalProcessed = (pRes.count || pRes.total || 0) + (pRes.failed || 0);

      jobs.products = {
        status: pRes.failed > 0 ? "partial" : "successfully",
        total: totalProcessed,
        success: pRes.count || pRes.total || 0,
        failed: pRes.failed || 0,
        failedProducts: pRes.failedProducts || [],
      };
    } catch (pErr) {
      console.error("[Product Sync Enqueue Error]", pErr.message || pErr);
      jobs.products = {
        status: "failed",
        total: 0,
        success: 0,
        failed: 0,
        error: pErr.message || "Product sync enqueue failed",
      };
    }

    // Step 2: Customer Sync Enqueue (Disabled temporarily - uncomment to re-enable)
    /*
    try {
      const cRes = await this.syncCustomersFromShopify(payload, user);
      jobs.customers = { status: 'queued', count: cRes.count || cRes.total || 0 };
    } catch (cErr) {
      console.error('[Customer Sync Enqueue Error]', cErr.message || cErr);
      jobs.customers = { status: 'failed', count: 0, error: cErr.message || 'Customer sync enqueue failed' };
    }
    */

    // Step 3: Order Sync Enqueue (Disabled temporarily - uncomment to re-enable)
    /*
    try {
      const oRes = await this.syncOrdersFromShopify(payload, user);
      jobs.orders = { status: 'queued', count: oRes.count || oRes.total || 0 };
    } catch (oErr) {
      console.error('[Order Sync Enqueue Error]', oErr.message || oErr);
      jobs.orders = { status: 'failed', count: 0, error: oErr.message || 'Order sync enqueue failed' };
    }
    */

    const overallSuccess = jobs.products.status === "queued";
    const partialSuccess = false;
    const now = new Date();

    let message = "Shopify product sync initiated successfully.";
    if (!overallSuccess) {
      message = "Shopify product sync failed to enqueue.";
    }

    return {
      data: {
        syncStatus: "initiated",
        lastSyncedAt: now,
        success: overallSuccess,
        partialSuccess,
        platform,
        message,
        jobs,
      },
    };
  }

  static async getAllProducts(query, user) {
    const brandId = user?.brandId;
    if (!brandId) {
      return { error: apimessages.forbidden, status: statusMaker.forbidden };
    }

    const page = parseInt(query.page) || 1;
    const limit = parseInt(query.limit) || 10;
    const offset = (page - 1) * limit;

    const whereClause = { brandId };
    if (query.status) {
      whereClause.status = query.status;
    }

    const { count, rows } = await Product.findAndCountAll({
      where: whereClause,
      include: [{ model: ProductVariant, as: "variants" }],
      limit,
      offset,
      order: [["createdAt", "DESC"]],
      distinct: true,
    });

    const integration = await Integration.findOne({
      where: { brandId, platform: "Shopify" },
    });
    const lastSyncedAt = integration ? integration.lastSyncedAt : null;

    return {
      data: {
        total: count,
        page,
        limit,
        totalPages: Math.ceil(count / limit),
        lastSyncedAt,
        products: rows,
      },
    };
  }

  /**
   * Performs a case-insensitive universal search and filter operation across Product and ProductVariant tables.
   * Leverages a highly optimized two-query pagination model to prevent duplicate entries and ensure complete variants list hydration.
   *
   * @param {Object} query - The query parameters from Express req.query.
   * @param {string} [query.search] - Search keyword (or query.q).
   * @param {number} [query.page=1] - Pagination page index.
   * @param {number} [query.limit=10] - Pagination page size (max capped to 100).
   * @param {string} [query.sortBy=createdAt] - Field to sort results by.
   * @param {string} [query.sortOrder=DESC] - Sorting order (ASC or DESC).
   * @param {string} [query.product_type] - Filter by product type.
   * @param {string} [query.platform] - Filter by platform type.
   * @param {string} [query.status] - Filter by product status.
   * @param {string} [query.inventory_status] - Filter by product inventory status.
   * @param {string} [query.sku] - Filter by variant SKU.
   * @param {string} [query.barcode] - Filter by variant barcode.
   * @param {string} [query.size] - Filter by variant size.
   * @param {number} [query.min_inventory] - Minimum inventory bounds check.
   * @param {number} [query.max_inventory] - Maximum inventory bounds check.
   * @param {Object} user - The authenticated user credentials.
   * @param {number} user.brandId - Associated Brand Identifier.
   * @returns {Promise<Object>} The paginated products lists, sync date, and metadata.
   */
  static async searchProducts(query, user) {
    const brandId = user?.brandId || query.brandId;
    if (!brandId) {
      return { error: apimessages.forbidden, status: statusMaker.forbidden };
    }

    // Helper to safely trim string query parameters
    const trimString = (val) =>
      typeof val === "string" ? val.trim() : undefined;

    // Sanitized Pagination parameters (capping limit to 100 to prevent heavy DB load)
    const page = Math.max(parseInt(query.page) || 1, 1);
    const rawLimit = parseInt(query.limit) || 10;
    const limit = Math.min(Math.max(rawLimit, 1), 100);
    const offset = (page - 1) * limit;

    // Sanitized Search query parameters
    const search = trimString(query.search || query.q);
    const sortBy = trimString(query.sortBy) || "createdAt";
    const sortOrder =
      String(trimString(query.sortOrder) || "DESC").toUpperCase() === "ASC"
        ? "ASC"
        : "DESC";

    // Filters
    const product_type = trimString(query.product_type);
    const platform = trimString(query.platform);
    const status = trimString(query.status);
    const inventory_status = trimString(query.inventory_status);
    const sku = trimString(query.sku);
    const barcode = trimString(query.barcode);
    const size = trimString(query.size);

    const whereClause = { brandId };

    // Apply optional product-level filters
    if (product_type) whereClause.product_type = product_type;
    if (platform) whereClause.platform = platform;
    if (status) whereClause.status = status;
    if (inventory_status) {
      whereClause.inventory_status = inventory_status;
    }

    // Validate and apply min/max inventory checks (numerical constraints)
    const minInvParsed = parseInt(query.min_inventory);
    const maxInvParsed = parseInt(query.max_inventory);
    if (!isNaN(minInvParsed) || !isNaN(maxInvParsed)) {
      whereClause.inventory_quantity = {};
      if (!isNaN(minInvParsed)) {
        whereClause.inventory_quantity[Op.gte] = minInvParsed;
      }
      if (!isNaN(maxInvParsed)) {
        whereClause.inventory_quantity[Op.lte] = maxInvParsed;
      }
    }

    // Apply optional variant-level filters
    const variantWhere = {};
    if (sku) {
      variantWhere.sku = { [Op.iLike]: `%${sku}%` };
    }
    if (barcode) {
      variantWhere.barcode = { [Op.iLike]: `%${barcode}%` };
    }
    if (size) {
      variantWhere.size = { [Op.iLike]: `%${size}%` };
    }

    // Build Universal Search condition across Product and ProductVariant fields
    if (search?.trim()) {
      const searchTerm = `%${search.trim()}%`;
      whereClause[Op.and] = [
        ...(whereClause[Op.and] || []),
        {
          [Op.or]: [
            // Product Fields
            { title: { [Op.iLike]: searchTerm } },
            { product_id: { [Op.iLike]: searchTerm } },
            { body_html: { [Op.iLike]: searchTerm } },
            { product_type: { [Op.iLike]: searchTerm } },
            { handle: { [Op.iLike]: searchTerm } },
            { status: { [Op.iLike]: searchTerm } },
            { inventory_status: { [Op.iLike]: searchTerm } },
            sequelize.where(
              sequelize.cast(sequelize.col("Product.tags"), "text"),
              { [Op.iLike]: searchTerm },
            ),
            // ProductVariant Fields
            { "$variants.title$": { [Op.iLike]: searchTerm } },
            { "$variants.sku$": { [Op.iLike]: searchTerm } },
            { "$variants.barcode$": { [Op.iLike]: searchTerm } },
            { "$variants.variant_id$": { [Op.iLike]: searchTerm } },
            { "$variants.description$": { [Op.iLike]: searchTerm } },
            { "$variants.size$": { [Op.iLike]: searchTerm } },
            { "$variants.inventory_item_id$": { [Op.iLike]: searchTerm } },
            sequelize.where(
              sequelize.cast(sequelize.col("variants.price"), "text"),
              { [Op.iLike]: searchTerm },
            ),
            sequelize.where(
              sequelize.cast(sequelize.col("variants.mrp"), "text"),
              { [Op.iLike]: searchTerm },
            ),
            sequelize.where(
              sequelize.cast(
                sequelize.col("variants.inventory_quantity"),
                "text",
              ),
              { [Op.iLike]: searchTerm },
            ),
          ],
        },
      ];
    }

    // Sorting constraints validation
    const allowedSortFields = [
      "createdAt",
      "updatedAt",
      "title",
      "inventory_quantity",
      "product_type",
    ];
    const resolvedSortBy = allowedSortFields.includes(sortBy)
      ? sortBy
      : "createdAt";
    const resolvedSortOrder = ["ASC", "DESC"].includes(sortOrder)
      ? sortOrder
      : "DESC";
    const order = [[resolvedSortBy, resolvedSortOrder]];

    // 1. Fetch matching paginated product IDs first to avoid variant filtering in final return
    const { count, rows: matchingProducts } = await Product.findAndCountAll({
      attributes: ["id"],
      where: whereClause,
      include: [
        {
          model: ProductVariant,
          as: "variants",
          attributes: [], // Only join for filtering, don't fetch attributes
          where: Object.keys(variantWhere).length ? variantWhere : undefined,
          required: Object.keys(variantWhere).length > 0,
        },
      ],
      limit,
      offset,
      order,
      distinct: true,
      subQuery: false,
    });

    const productIds = matchingProducts.map((p) => p.id);
    let products = [];

    // 2. Fetch full product details with all associated variants for the paginated slice
    if (productIds.length > 0) {
      products = await Product.findAll({
        where: { id: { [Op.in]: productIds } },
        include: [
          {
            model: ProductVariant,
            as: "variants",
          },
        ],
        order,
      });

      // Restore original ordering from productIds array (which contains the correct sorted order)
      const productMap = new Map(
        products.map((product) => [product.id, product]),
      );
      products = productIds.map((id) => productMap.get(id)).filter(Boolean);
    }

    const integration = await Integration.findOne({
      where: { brandId, platform: "Shopify" },
    });
    const lastSyncedAt = integration ? integration.lastSyncedAt : null;

    return {
      data: {
        products,
        pagination: {
          totalItems: count,
          totalPages: Math.ceil(count / limit),
          currentPage: page,
          pageSize: limit,
        },
        lastSyncedAt,
      },
    };
  }

  // static async getProductDetails(id, user) {
  //   const brandId = user?.brandId;
  //   if (!brandId) {
  //     return { error: apimessages.forbidden, status: statusMaker.forbidden };
  //   }

  //   const product = await Product.findOne({
  //     where: { product_id: id, brandId },
  //     include: [{ model: ProductVariant, as: 'variants' }]
  //   });

  //   if (!product) {
  //     return { error: apimessages.notFound, status: statusMaker.notFound };
  //   }

  //   return { data: product };
  // }

  static async getProductDetails(id, user = null) {
    const brandId = user?.brandId;
    const isNumeric = !isNaN(Number(id)) && Number.isInteger(Number(id));
    const whereClause = {
      ...(isNumeric
        ? { [Op.or]: [{ id: Number(id) }, { product_id: String(id) }] }
        : { product_id: String(id) }),
    };

    if (brandId) {
      whereClause.brandId = brandId;
    }

    const product = await Product.findOne({
      where: whereClause,
      include: [{ model: ProductVariant, as: "variants" }],
    });

    if (!product) {
      return {
        error: apimessages.notFound,
        status: statusMaker.notFound,
      };
    }

    return { data: product };
  }

  static async getProductDetailsByVariantId(variantId) {
    if (!variantId || !String(variantId).trim()) {
      return { error: "variantId is required", status: statusMaker.badRequest };
    }

    const cleanVariantId = String(variantId).trim();

    // 1. Search ProductVariant table strictly using variant_id = :variantId
    const variant = await ProductVariant.findOne({
      where: {
        variant_id: cleanVariantId,
      },
    });

    if (!variant) {
      return {
        error: `Variant with variant_id '${cleanVariantId}' not found`,
        status: statusMaker.notFound,
      };
    }

    // 2. Fetch parent product using productId
    const product = await Product.findOne({
      where: { id: variant.productId },
    });

    if (!product) {
      return {
        error: `Parent product for variant '${cleanVariantId}' not found`,
        status: statusMaker.notFound,
      };
    }

    const p = product.toJSON ? product.toJSON() : product;
    const v = variant.toJSON ? variant.toJSON() : variant;

    // 3. Complete product info with only matched variant details
    // const formattedData = {
    //   // id: p.id,
    //   // product_id: p.product_id,
    //   // title: p.title,
    //   // body_html: p.body_html,
    //   // product_type: p.product_type,
    //   // handle: p.handle,
    //   // status: p.status,
    //   // image: p.image,
    //   // images: p.images,
    //   // tags: p.tags,
    //   // inventory_quantity: p.inventory_quantity,
    //   // inventory_status: p.inventory_status,
    //   // vendorDetails: p.vendorDetails,
    //   // platform: p.platform,
    //   // variant: {
    //   id: v.id,
    //   variant_id: v.variant_id,
    //   title: v.title,
    //   description: v.description,
    //   sku: v.sku,
    //   barcode: v.barcode,
    //   size: v.size,
    //   price: v.price,
    //   mrp: v.mrp,
    //   image: v.image,
    //   images: v.images,
    //   inventory_quantity: v.inventory_quantity,
    //   inventory_item_id: v.inventory_item_id,
    //   inventory_policy: v.inventory_policy,
    //   inventory_management: v.inventory_management
    //   // }
    // };

    const formattedData = {
      productVariant: {
        // Variant fields
        id: v.id,
        variant_id: v.variant_id,
        title: v.title || p.title,
        description: v.description || p.body_html,
        sku: v.sku,
        barcode: v.barcode,
        size: v.size,
        price: v.price,
        mrp: v.mrp,
        // Variant ki apni image nahi hai to parent product ki images fallback
        image: v.image || (Array.isArray(p.images) ? p.images[0] : null) || null,
        images: Array.isArray(v.images) && v.images.length
          ? v.images
          : (Array.isArray(p.images) && p.images.length ? p.images : null),
        inventory_quantity: v.inventory_quantity,
        inventory_item_id: v.inventory_item_id,
        inventory_policy: v.inventory_policy,
        inventory_management: v.inventory_management,

        // Required product fields
        product_type: p.product_type,
        status: p.status,
        tags: p.tags,
        vendorDetails: p.vendorDetails,
        platform: p.platform,
      },
    };

    return { data: formattedData };

  }

  static async addProducts(payload, user) {
    const brandId = user?.brandId;
    if (!brandId) {
      return {
        error: "Brand ID is required (must be authenticated)",
        status: statusMaker.badRequest,
      };
    }

    let productList = [];
    if (Array.isArray(payload)) {
      productList = payload;
    } else if (payload && Array.isArray(payload.products)) {
      productList = payload.products;
    } else if (payload && typeof payload === "object") {
      productList = [payload];
    } else {
      return {
        error: "Invalid payload. Must be a product object or array of products",
        status: statusMaker.badRequest,
      };
    }

    if (productList.length === 0) {
      return {
        error: "Product list cannot be empty",
        status: statusMaker.badRequest,
      };
    }

    const slugify = (str) =>
      String(str)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-+|-+$/g, "");

    // ─── 1. Batch SQL Pre-Fetch existing records in DB to build fast lookup Sets ─────
    const productIdsInPayload = [];
    const handlesInPayload = [];
    const skusInPayload = [];
    const variantIdsInPayload = [];

    for (const item of productList) {
      if (item.product_id && String(item.product_id).trim()) {
        productIdsInPayload.push(String(item.product_id).trim());
      }
      const h =
        item.handle && String(item.handle).trim()
          ? slugify(item.handle)
          : item.title
            ? slugify(item.title)
            : null;
      if (h) handlesInPayload.push(h);

      if (Array.isArray(item.variants)) {
        for (const v of item.variants) {
          if (v.sku && String(v.sku).trim())
            skusInPayload.push(String(v.sku).trim());
          if ((v.variant_id || v.id) && String(v.variant_id || v.id).trim())
            variantIdsInPayload.push(String(v.variant_id || v.id).trim());
        }
      }
    }

    const dbExistingPids = new Set();
    const dbExistingHandles = new Set();
    const dbExistingSkus = new Set();
    const dbExistingVariantIds = new Set();

    if (productIdsInPayload.length > 0) {
      const rows = await Product.findAll({
        where: { product_id: { [Op.in]: productIdsInPayload }, brandId },
        attributes: ["product_id"],
      });
      rows.forEach((r) => dbExistingPids.add(r.product_id));
    }
    if (handlesInPayload.length > 0) {
      const rows = await Product.findAll({
        where: { handle: { [Op.in]: handlesInPayload }, brandId },
        attributes: ["handle"],
      });
      rows.forEach((r) => dbExistingHandles.add(r.handle));
    }
    if (skusInPayload.length > 0) {
      const rows = await ProductVariant.findAll({
        where: { sku: { [Op.in]: skusInPayload }, brandId },
        attributes: ["sku"],
      });
      rows.forEach((r) => dbExistingSkus.add(r.sku));
    }
    if (variantIdsInPayload.length > 0) {
      const rows = await ProductVariant.findAll({
        where: { variant_id: { [Op.in]: variantIdsInPayload }, brandId },
        attributes: ["variant_id"],
      });
      rows.forEach((r) => dbExistingVariantIds.add(r.variant_id));
    }

    // Dynamic tracking sets for items successfully created within this bulk request batch
    const batchCreatedPids = new Set();
    const batchCreatedHandles = new Set();
    const batchCreatedSkus = new Set();
    const batchCreatedVariantIds = new Set();

    const createdProducts = [];
    const errorList = [];
    let skippedCount = 0;
    let failedCount = 0;

    // ─── 2. Row-by-Row Independent Processing ──────────────────────────────────
    for (let index = 0; index < productList.length; index++) {
      const rowNum = index + 1; // 1-based row index
      const item = productList[index];

      // A. Title Validation
      const title = item.title ? String(item.title).trim() : null;
      if (!title) {
        errorList.push({
          row: rowNum,
          field: "title",
          value: null,
          reason: "Product title is required",
        });
        skippedCount++;
        continue;
      }

      // A1. Invalid Character Validation for title
      const restrictedCharPattern = /[<>{}[\]|\\]/;
      // if (restrictedCharPattern.test(title)) {
      //   errorList.push({ row: rowNum, field: 'title', value: title, reason: 'Product title contains invalid characters. Restricted characters: < > { } [ ] | \\' });
      //   skippedCount++;
      //   continue;
      // }

      // B. Handle Resolution & Uniqueness
      let handle = item.handle ? slugify(item.handle) : slugify(title);
      if (!handle) handle = slugify(title);

      if (dbExistingHandles.has(handle) || batchCreatedHandles.has(handle)) {
        errorList.push({
          row: rowNum,
          field: "handle",
          value: handle,
          reason: `Product handle '${handle}' already exists`,
        });
        skippedCount++;
        continue;
      }

      // C. Product ID Uniqueness (if provided)
      let pid = item.product_id ? String(item.product_id).trim() : null;
      if (pid) {
        if (dbExistingPids.has(pid) || batchCreatedPids.has(pid)) {
          errorList.push({
            row: rowNum,
            field: "product_id",
            value: pid,
            reason: `Product ID '${pid}' already exists`,
          });
          skippedCount++;
          continue;
        }
      }

      // C1. Invalid Character Validation for product_type
      if (item.product_type) {
        const productType = String(item.product_type).trim();
        if (restrictedCharPattern.test(productType)) {
          errorList.push({
            row: rowNum,
            field: "product_type",
            value: productType,
            reason:
              "Product type contains invalid characters. Restricted characters: < > { } [ ] | \\",
          });
          skippedCount++;
          continue;
        }
      }

      // D. Inventory Quantity Validation
      if (
        item.inventory_quantity !== undefined &&
        item.inventory_quantity !== null &&
        item.inventory_quantity !== ""
      ) {
        const qty = Number(item.inventory_quantity);
        if (isNaN(qty) || qty < 0) {
          errorList.push({
            row: rowNum,
            field: "inventory_quantity",
            value: item.inventory_quantity,
            reason: "Product inventory_quantity must be a non-negative number",
          });
          skippedCount++;
          continue;
        }
      }

      // E. Variants Validation
      const variants = Array.isArray(item.variants) ? item.variants : [];
      let variantValidationError = null;

      for (let vIdx = 0; vIdx < variants.length; vIdx++) {
        const v = variants[vIdx];

        v.title = v.title ? String(v.title).trim() : null;
        v.sku = v.sku ? String(v.sku).trim() : null;
        v.variant_id =
          v.variant_id || v.id ? String(v.variant_id || v.id).trim() : null;

        // SKU Uniqueness
        if (v.sku) {
          if (dbExistingSkus.has(v.sku) || batchCreatedSkus.has(v.sku)) {
            variantValidationError = {
              row: rowNum,
              field: "sku",
              value: v.sku,
              reason: `SKU '${v.sku}' already exists`,
            };
            break;
          }
        }

        // Variant ID Uniqueness
        if (v.variant_id) {
          if (
            dbExistingVariantIds.has(v.variant_id) ||
            batchCreatedVariantIds.has(v.variant_id)
          ) {
            variantValidationError = {
              row: rowNum,
              field: "variant_id",
              value: v.variant_id,
              reason: `variant_id '${v.variant_id}' already exists`,
            };
            break;
          }
        }

        // Price & MRP validation
        if (v.price !== undefined && v.price !== null && v.price !== "") {
          const p = Number(v.price);
          if (isNaN(p) || p < 0) {
            variantValidationError = {
              row: rowNum,
              field: "price",
              value: v.price,
              reason: `Variant[${vIdx}] price must be a valid non-negative number`,
            };
            break;
          }
        }
        if (v.mrp !== undefined && v.mrp !== null && v.mrp !== "") {
          const m = Number(v.mrp);
          if (isNaN(m) || m < 0) {
            variantValidationError = {
              row: rowNum,
              field: "mrp",
              value: v.mrp,
              reason: `Variant[${vIdx}] mrp must be a valid non-negative number`,
            };
            break;
          }
        }
        if (
          v.price != null &&
          v.price !== "" &&
          v.mrp != null &&
          v.mrp !== ""
        ) {
          const p = Number(v.price),
            m = Number(v.mrp);
          if (!isNaN(p) && !isNaN(m) && p > m) {
            variantValidationError = {
              row: rowNum,
              field: "price",
              value: v.price,
              reason: `Price (${p}) cannot be greater than MRP (${m})`,
            };
            break;
          }
        }

        // Variant Inventory Quantity Validation
        if (
          v.inventory_quantity !== undefined &&
          v.inventory_quantity !== null &&
          v.inventory_quantity !== ""
        ) {
          const vQty = Number(v.inventory_quantity);
          if (isNaN(vQty) || vQty < 0) {
            variantValidationError = {
              row: rowNum,
              field: "inventory_quantity",
              value: v.inventory_quantity,
              reason: `Variant[${vIdx}] inventory_quantity must be a non-negative number`,
            };
            break;
          }
        }
      }

      if (variantValidationError) {
        errorList.push(variantValidationError);
        skippedCount++;
        continue;
      }

      // F. Execute Row Transaction
      const transaction = await sequelize.transaction();
      try {
        const resolvedProductId = pid || crypto.randomUUID();

        let resolvedInventoryQuantity = Number(item.inventory_quantity) || 0;
        if (variants.length > 0) {
          const sumVariantsInventory = variants.reduce(
            (sum, v) =>
              sum + (v.inventory_quantity ? Number(v.inventory_quantity) : 0),
            0,
          );
          if (sumVariantsInventory > 0 && resolvedInventoryQuantity === 0) {
            resolvedInventoryQuantity = sumVariantsInventory;
          }
        }

        const resolvedInventoryStatus =
          item.inventory_status ||
          (resolvedInventoryQuantity > 0 ? "in_stock" : "out_of_stock");

        // Parse vendorDetails if string
        let parsedVendorDetails = null;
        if (item.vendorDetails) {
          if (typeof item.vendorDetails === 'string') {
            try {
              parsedVendorDetails = JSON.parse(item.vendorDetails);
            } catch (e) {
              parsedVendorDetails = { name: item.vendorDetails };
            }
          } else if (typeof item.vendorDetails === 'object') {
            parsedVendorDetails = item.vendorDetails;
          }
        }

        // Parse tags: convert string to array if needed
        let parsedTags = [];
        if (item.tags) {
          if (Array.isArray(item.tags)) {
            parsedTags = item.tags;
          } else if (typeof item.tags === 'string') {
            parsedTags = item.tags
              .split(/[,;]/)
              .map(t => t.trim())
              .filter(Boolean);
          }
        }

        // Parse images: ensure it's always an array
        let parsedImages = [];
        if (item.images) {
          if (Array.isArray(item.images)) {
            parsedImages = item.images;
          } else if (typeof item.images === 'string') {
            parsedImages = item.images
              .split(',')
              .map(img => img.trim())
              .filter(Boolean);
          }
        }

        const product = await Product.create(
          {
            brandId,
            product_id: resolvedProductId,
            title,
            body_html:
              item.body_html !== undefined && item.body_html !== null
                ? String(item.body_html).trim()
                : null,
            vendorDetails: parsedVendorDetails,
            product_type: item.product_type
              ? String(item.product_type).trim()
              : null,
            handle,
            status: item.status || "active",
            tags: parsedTags,
            images: parsedImages,
            image: null,
            platform: item.platform || "custom",
            inventory_quantity: resolvedInventoryQuantity,
            inventory_status: resolvedInventoryStatus,
          },
          { transaction },
        );

        if (variants.length > 0) {
          const variantsToCreate = variants.map((v) => {
            const resolvedVid =
              v.variant_id && String(v.variant_id).trim()
                ? String(v.variant_id).trim()
                : crypto.randomUUID();
            v.resolvedVariantId = resolvedVid;

            // Parse variant images: ensure it's always an array
            let variantImages = [];
            if (v.images) {
              if (Array.isArray(v.images)) {
                variantImages = v.images.filter(img => img !== null && img !== undefined && img !== '');
              } else if (typeof v.images === 'string') {
                variantImages = v.images
                  .split(',')
                  .map(img => img.trim())
                  .filter(Boolean);
              }
            }

            return {
              productId: product.id,
              brandId,
              barcode: v.barcode || null,
              variant_id: resolvedVid,
              title: v.title || `${title} Variant`,
              size: v.size || null,
              sku: v.sku || null,
              mrp:
                v.mrp !== "" && v.mrp !== null && v.mrp !== undefined
                  ? Number(v.mrp)
                  : null,
              price:
                v.price !== "" && v.price !== null && v.price !== undefined
                  ? Number(v.price)
                  : null,
              image: v.image || null,
              images: variantImages,
              description: v.description || null,
              inventory_item_id: v.inventory_item_id || null,
              inventory_quantity:
                v.inventory_quantity !== undefined &&
                v.inventory_quantity !== ""
                  ? Number(v.inventory_quantity)
                  : 0,
              inventory_policy: v.inventory_policy || null,
              inventory_management: v.inventory_management || null,
            };
          });
          await ProductVariant.bulkCreate(variantsToCreate, { transaction });
        }

        const reloaded = await Product.findOne({
          where: { id: product.id },
          include: [{ model: ProductVariant, as: "variants" }],
          transaction,
        });

        await transaction.commit();

        // Update batch tracking sets
        batchCreatedHandles.add(handle);
        if (resolvedProductId) batchCreatedPids.add(resolvedProductId);
        for (const v of variants) {
          if (v.sku) batchCreatedSkus.add(v.sku);
          if (v.resolvedVariantId)
            batchCreatedVariantIds.add(v.resolvedVariantId);
        }

        createdProducts.push(reloaded);
      } catch (err) {
        await transaction.rollback();

        if (err.name === "SequelizeUniqueConstraintError") {
          const field = err.errors?.[0]?.path || "field";
          const value = err.errors?.[0]?.value || "";
          errorList.push({
            row: rowNum,
            field,
            value,
            reason: `The ${field} '${value}' is already in use. Please use a different value.`,
          });
          skippedCount++;
        } else {
          console.error(`[Bulk Import Error Row ${rowNum}]`, err);
          errorList.push({
            row: rowNum,
            field: "system",
            value: null,
            reason: err.message || "System error while saving product",
          });
          failedCount++;
        }
      }
    }

    // ─── 3. Final Summary Response ──────────────────────────────────────────────
    return {
      data: {
        success: true,
        summary: {
          total: productList.length,
          created: createdProducts.length,
          skipped: skippedCount,
          failed: failedCount,
        },
        products: createdProducts,
        errors: errorList,
      },
    };
  }

  static async addSingleProduct(payload, productFiles, variantFilesMap, user) {
    const brandId = user?.brandId;
    if (!brandId) {
      return {
        error: "Brand ID is required (must be authenticated)",
        status: statusMaker.badRequest,
      };
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────
    const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
    const ALLOWED_MIME_TYPES = [
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
    ];
    const ALLOWED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];

    const isAllowedImage = (file) => {
      const mimetype = (file.mimetype || "").toLowerCase();
      const ext = file.originalname
        ? file.originalname
            .toLowerCase()
            .slice(file.originalname.lastIndexOf("."))
        : "";
      return (
        ALLOWED_MIME_TYPES.includes(mimetype) ||
        ALLOWED_EXTENSIONS.includes(ext)
      );
    };

    const slugify = (str) =>
      String(str)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-+|-+$/g, "");

    const normalizeInventoryStatus = (val) => {
      if (!val) return null;
      const lower = String(val)
        .toLowerCase()
        .replace(/[\s-]+/g, "_");
      if (["in_stock", "instock"].includes(lower)) return "in_stock";
      if (["out_of_stock", "outofstock", "out_stock"].includes(lower))
        return "out_of_stock";
      return null;
    };

    const trimStr = (val) =>
      val !== undefined && val !== null ? String(val).trim() || null : null;

    // Cloudinary cleanup helper — extract public_id or fallback to URL match
    const normalizeImageUrl = (value) => {
      if (value == null) return null;

      if (typeof value !== "string") return value;

      try {
        const parsed = JSON.parse(value);

        // JSON-stringified URL ko normal URL mein convert karega
        if (typeof parsed === "string") {
          return parsed;
        }

        return value;
      } catch {
        // Already normal URL hai
        return value;
      }
    };

    // const cleanupCloudinaryUrls = async (uploadedItems) => {
    //   for (const item of uploadedItems) {
    //     try {
    //       if (item?.public_id) {
    //         await cloudinary.uploader.destroy(item.public_id);
    //       } else {
    //         const urlStr = typeof item === "string" ? item : item?.url;
    //         if (urlStr) {
    //           const match = urlStr.match(
    //             /\/upload\/(?:v\d+\/)?(.+?)(?:\.\w+)?$/,
    //           );
    //           if (match && match[1]) {
    //             await cloudinary.uploader.destroy(match[1]);
    //           }
    //         }
    //       }
    //     } catch (cleanupErr) {
    //       console.error("[Cloudinary Cleanup Error]", cleanupErr?.message);
    //     }
    //   }
    // };

    const cleanupCloudinaryUrls = async (urls) => {
      for (const url of urls) {
        try {
          const normalizedUrl = normalizeImageUrl(url);

          if (!normalizedUrl) continue;

          const match = String(normalizedUrl).match(
            /\/upload\/(?:v\d+\/)?(.+?)(?:\.\w+)?$/,
          );

          if (match && match[1]) {
            await cloudinary.uploader.destroy(match[1]);
          }
        } catch (error) {
          console.error("Cloudinary cleanup failed:", url, error.message);
        }
      }
    };

    // ─── Parse & normalize payload ────────────────────────────────────────────
    let {
      product_id,
      title,
      body_html,
      vendorDetails,
      product_type,
      handle,
      status = "active",
      tags,
      platform = "custom",
      variants = [],
      inventory_quantity,
      inventory_status,
    } = payload;

    // Trim product string fields (including body_html)
    title = trimStr(title);
    handle = trimStr(handle);
    product_type = trimStr(product_type);
    body_html =
      body_html !== undefined && body_html !== null
        ? String(body_html).trim()
        : null;

    // Require title
    if (!title) {
      return { error: "Product title is required", status: 400 };
    }

    // Require at least one variant
    if (!Array.isArray(variants) || variants.length === 0) {
      return { error: "At least one variant is required", status: 400 };
    }

    // Parse vendorDetails — strict: fail on bad JSON
    if (typeof vendorDetails === "string") {
      try {
        vendorDetails = JSON.parse(vendorDetails);
      } catch (_) {
        return { error: "Invalid vendorDetails JSON", status: 400 };
      }
    }

    // Parse & normalize tags — deduplicate
    if (typeof tags === "string") {
      try {
        tags = JSON.parse(tags);
      } catch (_) {
        tags = tags.trim()
          ? tags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean)
          : [];
      }
    }
    if (!Array.isArray(tags)) tags = [];
    // Deduplicate tags (case-insensitive)
    const tagsSeen = new Set();
    tags = tags.filter((t) => {
      const key = String(t).toLowerCase();
      if (tagsSeen.has(key)) return false;
      tagsSeen.add(key);
      return true;
    });

    // Validate product inventory_quantity
    const rawProductQty =
      inventory_quantity !== undefined ? Number(inventory_quantity) : 0;
    if (isNaN(rawProductQty) || rawProductQty < 0) {
      return {
        error: "inventory_quantity must be a non-negative number",
        status: 400,
      };
    }

    // Auto-generate handle if not provided
    if (!handle) {
      handle = slugify(title);
    }

    // Validate product image count, type, and size
    if (Array.isArray(productFiles) && productFiles.length > 0) {
      if (productFiles.length > 10) {
        return { error: "Product images cannot exceed 10", status: 400 };
      }
      for (const file of productFiles) {
        if (!isAllowedImage(file)) {
          return {
            error: `Invalid product image type: "${file.originalname || "unknown"}". Allowed: jpg, jpeg, png, webp`,
            status: 400,
          };
        }
        if (file.size > MAX_IMAGE_BYTES) {
          return {
            error: `Product image "${file.originalname || "unknown"}" exceeds 5 MB size limit`,
            status: 400,
          };
        }
      }
    }

    // Validate variants — trim, numeric checks, price<=mrp, duplicate SKU & variant_id within request, image limits
    const skuSetInRequest = new Set();
    const variantIdSetInRequest = new Set();

    for (let i = 0; i < variants.length; i++) {
      const v = variants[i];

      // Trim variant string fields
      v.title = trimStr(v.title);
      v.variant_id = trimStr(v.variant_id);
      v.sku = trimStr(v.sku);
      v.barcode = trimStr(v.barcode);
      v.size = trimStr(v.size);
      v.inventory_policy = trimStr(v.inventory_policy);
      v.inventory_management = trimStr(v.inventory_management);
      v.description =
        v.description !== undefined && v.description !== null
          ? String(v.description).trim() || null
          : null;

      // Duplicate variant_id within request
      if (v.variant_id) {
        if (variantIdSetInRequest.has(v.variant_id)) {
          return {
            error: `Duplicate variant_id within request: ${v.variant_id}`,
            status: 400,
          };
        }
        variantIdSetInRequest.add(v.variant_id);
      }

      // Duplicate SKU within request
      if (v.sku) {
        if (skuSetInRequest.has(v.sku)) {
          return {
            error: `Duplicate SKU within request: ${v.sku}`,
            status: 400,
          };
        }
        skuSetInRequest.add(v.sku);
      }

      // Numeric field validation
      if (v.price !== undefined && v.price !== null && v.price !== "") {
        const n = Number(v.price);
        if (isNaN(n) || n < 0)
          return {
            error: `Variant[${i}] price must be a non-negative number`,
            status: 400,
          };
      }
      if (v.mrp !== undefined && v.mrp !== null && v.mrp !== "") {
        const n = Number(v.mrp);
        if (isNaN(n) || n < 0)
          return {
            error: `Variant[${i}] mrp must be a non-negative number`,
            status: 400,
          };
      }
      if (
        v.inventory_quantity !== undefined &&
        v.inventory_quantity !== null &&
        v.inventory_quantity !== ""
      ) {
        const n = Number(v.inventory_quantity);
        if (isNaN(n) || n < 0)
          return {
            error: `Variant[${i}] inventory_quantity must be a non-negative number`,
            status: 400,
          };
      }

      // price <= mrp
      if (v.price != null && v.price !== "" && v.mrp != null && v.mrp !== "") {
        const p = Number(v.price),
          m = Number(v.mrp);
        if (!isNaN(p) && !isNaN(m) && p > m) {
          return {
            error: `Variant[${i}] price (${p}) cannot be greater than mrp (${m})`,
            status: 400,
          };
        }
      }

      // Validate variant image count, type, and size
      const variantFiles = variantFilesMap[i] || [];
      if (variantFiles.length > 6) {
        return { error: `Variant[${i}] images cannot exceed 6`, status: 400 };
      }
      for (const file of variantFiles) {
        if (!isAllowedImage(file)) {
          return {
            error: `Invalid variant[${i}] image type: "${file.originalname || "unknown"}". Allowed: jpg, jpeg, png, webp`,
            status: 400,
          };
        }
        if (file.size > MAX_IMAGE_BYTES) {
          return {
            error: `Variant[${i}] image "${file.originalname || "unknown"}" exceeds 5 MB size limit`,
            status: 400,
          };
        }
      }
    }

    // ─── Begin transaction ────────────────────────────────────────────────────
    const transaction = await sequelize.transaction();

    // Track all uploaded Cloudinary objects for cleanup on failure
    const allUploadedObjects = [];

    try {
      // 1. Validate (brandId, product_id) uniqueness in DB (if provided)
      if (product_id && String(product_id).trim()) {
        const productExists = await Product.findOne({
          where: { product_id: String(product_id).trim(), brandId },
          transaction,
        });
        if (productExists) {
          throw {
            error: `Product already exists with product_id: ${product_id}`,
            status: 400,
          };
        }
      }

      // 2. Validate (brandId, sku) uniqueness in DB
      const skusToCheck = [...skuSetInRequest];
      if (skusToCheck.length > 0) {
        const existingSkus = await ProductVariant.findAll({
          where: { sku: { [Op.in]: skusToCheck }, brandId },
          attributes: ["sku"],
          transaction,
        });
        if (existingSkus.length > 0) {
          const conflicting = existingSkus.map((r) => r.sku).join(", ");
          throw {
            error: `SKU(s) already exist in database: ${conflicting}`,
            status: 400,
          };
        }
      }

      // 3. Validate (brandId, variant_id) uniqueness in DB
      const variantIdsToCheck = [...variantIdSetInRequest];
      if (variantIdsToCheck.length > 0) {
        const existingVariantIds = await ProductVariant.findAll({
          where: { variant_id: { [Op.in]: variantIdsToCheck }, brandId },
          attributes: ["variant_id"],
          transaction,
        });
        if (existingVariantIds.length > 0) {
          const conflicting = existingVariantIds
            .map((r) => r.variant_id)
            .join(", ");
          throw {
            error: `variant_id(s) already exist in database: ${conflicting}`,
            status: 400,
          };
        }
      }

      // Resolve unique handle — auto-suffix if already taken
      let finalHandle = handle;
      let handleCandidate = handle;
      let suffix = 1;
      while (true) {
        const handleExists = await Product.findOne({
          where: { handle: handleCandidate, brandId },
          transaction,
        });
        if (!handleExists) {
          finalHandle = handleCandidate;
          break;
        }
        handleCandidate = `${handle}-${suffix}`;
        suffix++;
        if (suffix > 100) {
          throw {
            error: `Unable to generate a unique handle for: ${handle}`,
            status: 400,
          };
        }
      }

      // Upload Product Images concurrently using Promise.all()
      const productUploadedUrls = [];
      if (Array.isArray(productFiles) && productFiles.length > 0) {
        const uploadedObjs = await Promise.all(
          productFiles.map((file) => uploadImage(file, "products")),
        );
        for (const obj of uploadedObjs) {
          productUploadedUrls.push(obj.url);
          allUploadedObjects.push(obj);
        }
      }
      const firstProductImage =
        productUploadedUrls.length > 0 ? productUploadedUrls[0] : null;

      // Generate product_id using standard UUID format: crypto.randomUUID()
      const resolvedProductId =
        product_id && String(product_id).trim()
          ? String(product_id).trim()
          : crypto.randomUUID();

      // Calculate total inventory
      let resolvedInventoryQuantity = rawProductQty;
      const sumVariantsInventory = variants.reduce(
        (sum, v) =>
          sum + (v.inventory_quantity ? Number(v.inventory_quantity) : 0),
        0,
      );
      if (sumVariantsInventory > 0 && resolvedInventoryQuantity === 0) {
        resolvedInventoryQuantity = sumVariantsInventory;
      }

      // Normalize inventory_status
      const resolvedInventoryStatus =
        normalizeInventoryStatus(inventory_status) ||
        (resolvedInventoryQuantity > 0 ? "in_stock" : "out_of_stock");

      // Create Product
      // Ensure tags and images are proper arrays, not stringified JSON
      let finalTags = tags;
      if (typeof finalTags === "string") {
        try {
          finalTags = JSON.parse(finalTags);
        } catch (e) {
          finalTags = [];
        }
      }
      if (!Array.isArray(finalTags)) {
        finalTags = [];
      }

      let finalImages = productUploadedUrls;
      if (typeof finalImages === "string") {
        try {
          finalImages = JSON.parse(finalImages);
        } catch (e) {
          finalImages = [];
        }
      }
      if (!Array.isArray(finalImages)) {
        finalImages = [];
      }

      console.log(
        "[addSingleProduct] Before create - finalTags:",
        Array.isArray(finalTags) ? "array" : typeof finalTags,
        finalTags,
      );
      console.log(
        "[addSingleProduct] Before create - finalImages:",
        Array.isArray(finalImages) ? "array" : typeof finalImages,
        finalImages,
      );

      const product = await Product.create(
        {
          brandId,
          product_id: resolvedProductId,
          title,
          body_html,
          vendorDetails,
          product_type,
          handle: finalHandle,
          status,
          tags: finalTags,
          images: finalImages,
          // image: firstProductImage,
          image: firstProductImage ? JSON.stringify(firstProductImage) : null,
          platform,
          inventory_quantity: resolvedInventoryQuantity,
          inventory_status: resolvedInventoryStatus,
        },
        { transaction },
      );

      // Upload Variant Images concurrently using Promise.all()
      const variantUploadPromises = [];
      const variantIndexMap = [];

      for (let i = 0; i < variants.length; i++) {
        const files = variantFilesMap[i] || [];
        for (const file of files) {
          variantUploadPromises.push(uploadImage(file, "variants"));
          variantIndexMap.push(i);
        }
      }

      const variantUploadedObjects = await Promise.all(variantUploadPromises);
      allUploadedObjects.push(...variantUploadedObjects);

      // Group variant images by variant index
      const variantImageUrlsMap = {};
      for (let k = 0; k < variantUploadedObjects.length; k++) {
        const vIndex = variantIndexMap[k];
        if (!variantImageUrlsMap[vIndex]) variantImageUrlsMap[vIndex] = [];
        variantImageUrlsMap[vIndex].push(variantUploadedObjects[k].url);
      }

      // Create Variants
      const variantsToCreate = [];
      for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        const variantUploadedUrls = variantImageUrlsMap[i] || [];
        const firstVariantImage =
          variantUploadedUrls.length > 0 ? variantUploadedUrls[0] : null;

        // Generate variant_id using existing project pattern: crypto.randomUUID()
        const resolvedVariantId =
          v.variant_id && String(v.variant_id).trim()
            ? String(v.variant_id).trim()
            : crypto.randomUUID();

        variantsToCreate.push({
          productId: product.id,
          brandId,
          barcode: v.barcode || null,
          variant_id: resolvedVariantId,
          title: v.title || "Default Title",
          size: v.size || null,
          sku: v.sku || null,
          mrp:
            v.mrp !== "" && v.mrp !== null && v.mrp !== undefined
              ? Number(v.mrp)
              : null,
          price:
            v.price !== "" && v.price !== null && v.price !== undefined
              ? Number(v.price)
              : null,
          // image: firstVariantImage,
          image: firstVariantImage ? JSON.stringify(firstVariantImage) : null,
          images: variantUploadedUrls,
          description: v.description || null,
          inventory_item_id: v.inventory_item_id || null,
          inventory_quantity:
            v.inventory_quantity !== undefined && v.inventory_quantity !== ""
              ? Number(v.inventory_quantity)
              : 0,
          inventory_policy: v.inventory_policy || null,
          inventory_management: v.inventory_management || null,
        });
      }
      await ProductVariant.bulkCreate(variantsToCreate, { transaction });

      // Reload with variants and return
      const reloaded = await Product.findOne({
        where: { id: product.id },
        include: [{ model: ProductVariant, as: "variants" }],
        transaction,
      });

      await transaction.commit();
      return { data: reloaded };
    } catch (error) {
      await transaction.rollback();

      // Cleanup any uploaded Cloudinary images using public_id on failure
      if (allUploadedObjects.length > 0) {
        await cleanupCloudinaryUrls(allUploadedObjects);
      }

      if (error.name === "SequelizeUniqueConstraintError") {
        const field = error.errors?.[0]?.path || "field";
        const value = error.errors?.[0]?.value || "";
        return {
          error: `Duplicate record conflict: ${field} '${value}' already exists for this brand.`,
          status: 400,
        };
      }

      if (error.error && error.status) {
        return error;
      }
      console.error("Add Single Product Error:", error);
      return { error: error.message || "Internal server error", status: 500 };
    }
  }

  static async updateSingleProduct(
    productId,
    payload,
    productFiles = [],
    variantFilesMap = {},
    user,
  ) {
    const brandId = user?.brandId;
    if (!brandId) {
      return {
        error: "Brand ID is required (must be authenticated)",
        status: statusMaker.badRequest,
      };
    }

    if (!productId) {
      return {
        error: "Product ID is required",
        status: statusMaker.badRequest,
      };
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────
    const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
    const ALLOWED_MIME_TYPES = [
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
    ];
    const ALLOWED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];

    const isAllowedImage = (file) => {
      const mimetype = (file.mimetype || "").toLowerCase();
      const ext = file.originalname
        ? file.originalname
            .toLowerCase()
            .slice(file.originalname.lastIndexOf("."))
        : "";
      return (
        ALLOWED_MIME_TYPES.includes(mimetype) ||
        ALLOWED_EXTENSIONS.includes(ext)
      );
    };

    const trimStr = (val) =>
      val !== undefined && val !== null ? String(val).trim() || null : null;

    const cleanupCloudinaryUrls = async (urls) => {
      if (!Array.isArray(urls) || urls.length === 0) return;
      for (const url of urls) {
        try {
          const match = String(url).match(
            /\/upload\/(?:v\d+\/)?(.+?)(?:\.\w+)?$/,
          );
          if (match && match[1]) {
            await cloudinary.uploader.destroy(match[1]);
          }
        } catch (cleanupErr) {
          console.error("[Cloudinary Cleanup Error]", cleanupErr?.message);
        }
      }
    };

    // ─── Find Product ────────────────────────────────────────────────────────
    const product = await Product.findOne({
      where: {
        [Op.or]: [
          { product_id: String(productId) },
          ...(isNaN(Number(productId)) ? [] : [{ id: Number(productId) }]),
        ],
        brandId,
      },
    });

    if (!product) {
      return { error: "Product not found", status: 404 };
    }

    // ─── Parse & normalize payload ────────────────────────────────────────────
    let {
      title,
      body_html,
      vendorDetails,
      product_type,
      status,
      tags,
      deleteVariantIds = [],
      variants = [],
    } = payload;

    // Normalize deleteVariantIds
    if (typeof deleteVariantIds === "string") {
      try {
        deleteVariantIds = JSON.parse(deleteVariantIds);
      } catch (_) {
        deleteVariantIds = deleteVariantIds.trim()
          ? deleteVariantIds
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
      }
    }
    if (!Array.isArray(deleteVariantIds)) deleteVariantIds = [];
    const deleteVariantSet = new Set(
      deleteVariantIds.map(String).filter(Boolean),
    );

    // Normalize variants
    if (!Array.isArray(variants)) variants = [];

    // Check conflict: Variant appears in both deleteVariantIds and variants
    for (const v of variants) {
      if (v?.variant_id && deleteVariantSet.has(String(v.variant_id))) {
        return {
          error: "Variant cannot be updated and deleted in the same request",
          status: 400,
        };
      }
    }

    // Parse vendorDetails — strict: fail on bad JSON if provided
    if (vendorDetails !== undefined && typeof vendorDetails === "string") {
      try {
        vendorDetails = JSON.parse(vendorDetails);
      } catch (_) {
        return { error: "Invalid vendorDetails JSON", status: 400 };
      }
    }

    // Trim product string fields if provided
    if (title !== undefined) {
      title = trimStr(title);
      if (!title) {
        return { error: "Product title cannot be empty", status: 400 };
      }
    }
    if (product_type !== undefined) product_type = trimStr(product_type);
    if (body_html !== undefined)
      body_html = body_html !== null ? String(body_html).trim() : null;

    // Validate status if provided
    if (status !== undefined) {
      status = trimStr(status);
      const validStatuses = ["active", "draft", "archived"];
      if (!validStatuses.includes(status)) {
        return {
          error: "Invalid status. Allowed: active, draft, archived",
          status: 400,
        };
      }
    }

    // Parse & normalize tags — deduplicate
    if (tags !== undefined) {
      if (typeof tags === "string") {
        try {
          tags = JSON.parse(tags);
        } catch (_) {
          tags = tags.trim()
            ? tags
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean)
            : [];
        }
      }
      if (!Array.isArray(tags)) tags = [];
      const tagsSeen = new Set();
      tags = tags.filter((t) => {
        const key = String(t).toLowerCase();
        if (tagsSeen.has(key)) return false;
        tagsSeen.add(key);
        return true;
      });
    }

    // Validate product image files
    if (Array.isArray(productFiles) && productFiles.length > 0) {
      if (productFiles.length > 10) {
        return { error: "Product images cannot exceed 10", status: 400 };
      }
      for (const file of productFiles) {
        if (!isAllowedImage(file)) {
          return {
            error: `Invalid product image type: "${file.originalname || "unknown"}". Allowed: jpg, jpeg, png, webp`,
            status: 400,
          };
        }
        if (file.size > MAX_IMAGE_BYTES) {
          return {
            error: `Product image "${file.originalname || "unknown"}" exceeds 5 MB size limit`,
            status: 400,
          };
        }
      }
    }

    // Validate variants — trim, numeric checks, price<=mrp, duplicate SKU/barcode/variant_id within request, image limits
    const skuSetInRequest = new Set();
    const barcodeSetInRequest = new Set();
    const variantIdSetInRequest = new Set();

    for (let i = 0; i < variants.length; i++) {
      const v = variants[i];

      // Trim variant string fields
      v.title = trimStr(v.title);
      v.sku = trimStr(v.sku);
      v.barcode = trimStr(v.barcode);
      v.size = trimStr(v.size);
      v.inventory_policy = trimStr(v.inventory_policy);
      v.inventory_management = trimStr(v.inventory_management);
      v.description =
        v.description !== undefined && v.description !== null
          ? String(v.description).trim() || null
          : null;

      // Duplicate variant_id within request
      if (v.variant_id) {
        const vid = String(v.variant_id).trim();
        if (variantIdSetInRequest.has(vid)) {
          return {
            error: `Duplicate variant_id within request: ${vid}`,
            status: 400,
          };
        }
        variantIdSetInRequest.add(vid);
      }

      // Numeric field validation
      if (v.price !== undefined && v.price !== null && v.price !== "") {
        const n = Number(v.price);
        if (isNaN(n) || n < 0)
          return {
            error: `Variant[${i}] price must be a non-negative number`,
            status: 400,
          };
      }
      if (v.mrp !== undefined && v.mrp !== null && v.mrp !== "") {
        const n = Number(v.mrp);
        if (isNaN(n) || n < 0)
          return {
            error: `Variant[${i}] mrp must be a non-negative number`,
            status: 400,
          };
      }
      if (
        v.inventory_quantity !== undefined &&
        v.inventory_quantity !== null &&
        v.inventory_quantity !== ""
      ) {
        const n = Number(v.inventory_quantity);
        if (isNaN(n) || n < 0)
          return {
            error: `Variant[${i}] inventory_quantity must be a non-negative number`,
            status: 400,
          };
      }

      // price <= mrp
      if (v.price != null && v.price !== "" && v.mrp != null && v.mrp !== "") {
        const p = Number(v.price),
          m = Number(v.mrp);
        if (!isNaN(p) && !isNaN(m) && p > m) {
          return {
            error: `Variant[${i}] price (${p}) cannot be greater than mrp (${m})`,
            status: 400,
          };
        }
      }

      // Duplicate SKU within request
      if (v.sku) {
        if (skuSetInRequest.has(v.sku)) {
          return {
            error: `Duplicate SKU within request: ${v.sku}`,
            status: 400,
          };
        }
        skuSetInRequest.add(v.sku);
      }

      // Duplicate Barcode within request
      if (v.barcode) {
        if (barcodeSetInRequest.has(v.barcode)) {
          return {
            error: `Duplicate barcode within request: ${v.barcode}`,
            status: 400,
          };
        }
        barcodeSetInRequest.add(v.barcode);
      }

      // Validate variant image count, type, and size
      const variantFiles = variantFilesMap[i] || [];
      if (variantFiles.length > 6) {
        return { error: `Variant[${i}] images cannot exceed 6`, status: 400 };
      }
      for (const file of variantFiles) {
        if (!isAllowedImage(file)) {
          return {
            error: `Invalid variant[${i}] image type: "${file.originalname || "unknown"}". Allowed: jpg, jpeg, png, webp`,
            status: 400,
          };
        }
        if (file.size > MAX_IMAGE_BYTES) {
          return {
            error: `Variant[${i}] image "${file.originalname || "unknown"}" exceeds 5 MB size limit`,
            status: 400,
          };
        }
      }
    }

    // ─── Begin Transaction ────────────────────────────────────────────────────
    const transaction = await sequelize.transaction();
    const allUploadedUrls = [];
    const oldCloudinaryUrlsToDelete = [];

    try {
      // 1. DB Uniqueness checks for SKUs and Barcodes
      for (const v of variants) {
        let existingVariant = null;
        if (v.variant_id) {
          // First try exact match with this product
          existingVariant = await ProductVariant.findOne({
            where: { productId: product.id, variant_id: String(v.variant_id) },
            transaction,
          });

          // If not found in this product, check if variant exists ANYWHERE (might be orphaned)
          if (!existingVariant) {
            const variantInDb = await ProductVariant.findOne({
              where: { variant_id: String(v.variant_id) },
              transaction,
            });
            // For partial updates: skip missing variants (don't throw error)
            // Frontend can still update product, delete images, etc.
            if (variantInDb) {
              console.warn(`⚠️  Variant ${v.variant_id} exists but belongs to different product (ID: ${variantInDb.productId}, expected: ${product.id})`);
            }
            continue; // Skip uniqueness checks for non-existent or orphaned variant
          }
        }

        // SKU Uniqueness check (only if variant exists)
        if (v.sku) {
          const skuWhere = { sku: v.sku, brandId };
          if (existingVariant) {
            skuWhere.id = { [Op.ne]: existingVariant.id };
          }
          const skuExists = await ProductVariant.findOne({
            where: skuWhere,
            transaction,
          });
          if (skuExists) {
            throw {
              error: `SKU already exists in database: ${v.sku}`,
              status: 400,
            };
          }
        }

        // Barcode Uniqueness check (only if variant exists)
        if (v.barcode) {
          const barcodeWhere = { barcode: v.barcode, brandId };
          if (existingVariant) {
            barcodeWhere.id = { [Op.ne]: existingVariant.id };
          }
          const barcodeExists = await ProductVariant.findOne({
            where: barcodeWhere,
            transaction,
          });
          if (barcodeExists) {
            throw {
              error: `Barcode already exists in database: ${v.barcode}`,
              status: 400,
            };
          }
        }
      }

      // 2. Product Images — whatever frontend sends, save it
      const productUpdateData = {};
      if (title !== undefined) productUpdateData.title = title;
      if (body_html !== undefined) productUpdateData.body_html = body_html;
      if (vendorDetails !== undefined)
        productUpdateData.vendorDetails = vendorDetails;
      if (product_type !== undefined)
        productUpdateData.product_type = product_type;
      if (status !== undefined) productUpdateData.status = status;
      if (tags !== undefined) productUpdateData.tags = tags;

      // Handle product images
      // If frontend sends files → upload them (replace old)
      // If frontend sends empty images array → clear them
      // If frontend sends nothing → keep existing (true partial update)
      if (Array.isArray(productFiles) && productFiles.length > 0) {
        // New files uploaded - delete old images
        if (Array.isArray(product.images))
          oldCloudinaryUrlsToDelete.push(...product.images);
        if (product.image) oldCloudinaryUrlsToDelete.push(product.image);

        // Upload and save new files
        const newProductUrls = [];
        for (const file of productFiles) {
          const uploadResult = await uploadImage(file, "products");
          const url = uploadResult.url;
          newProductUrls.push(url);
          allUploadedUrls.push(url);
        }

        productUpdateData.images = newProductUrls;
        productUpdateData.image =
          newProductUrls.length > 0 ? JSON.stringify(newProductUrls[0]) : null;
      } else if (payload.images !== undefined) {
        // Frontend explicitly sent images array (even if empty) → use it
        const explicitImages = Array.isArray(payload.images) ? payload.images : [];

        // Delete old images if clearing
        if (explicitImages.length === 0) {
          if (Array.isArray(product.images))
            oldCloudinaryUrlsToDelete.push(...product.images);
          if (product.image) oldCloudinaryUrlsToDelete.push(product.image);
        }

        productUpdateData.images = explicitImages;
        productUpdateData.image = explicitImages.length > 0 ? JSON.stringify(explicitImages[0]) : null;
      }
      // If neither files nor payload.images → don't touch images (partial update)

      if (Object.keys(productUpdateData).length > 0) {
        await product.update(productUpdateData, { transaction });
      }

      // 3. Delete Variants
      // ── Two deletion strategies ────────────────────────────────────────────────
      // Strategy A: List-based (if variants were explicitly provided)
      //   → variants: [] (empty) means delete all
      //   → variants: [v1, v2] means delete all EXCEPT v1, v2
      // Strategy B: Explicit IDs (if deleteVariantIds was provided)
      //   → Delete only these IDs
      // ──────────────────────────────────────────────────────────────────────────

      const variantsExplicitlySent = payload._variantsExplicitlySent === true;
      let deleteIds = [];

      if (variantsExplicitlySent && payload._isFullVariantReplacement === true) {
        // Strategy A: List-based deletion (ONLY for full replacement, not partial update!)
        // Build list of variant_ids that SHOULD exist (from the provided variants)
        const providedVariantIds = variants
          .filter(v => v.variant_id)
          .map(v => String(v.variant_id));

        // Find all existing variants for this product
        const allExistingVariants = await ProductVariant.findAll({
          where: { productId: product.id },
          transaction,
        });

        // Variants to delete: exist in DB but NOT in the provided list
        deleteIds = allExistingVariants
          .filter(ev => !providedVariantIds.includes(String(ev.variant_id)))
          .map(ev => ev.variant_id);

        console.log(`\n📋 LIST-BASED DELETION (FULL REPLACEMENT):`);
        console.log(`  - Variants explicitly sent: ${providedVariantIds.length}`);
        console.log(`  - Existing variants in DB: ${allExistingVariants.length}`);
        console.log(`  - To delete: ${deleteIds.length}`);
      } else {
        // Strategy B: Explicit deletion (use deleteVariantIds if provided)
        // For partial updates: ONLY delete variants explicitly listed in deleteVariantIds
        deleteIds = [...deleteVariantSet];
        if (deleteIds.length > 0) {
          console.log(`\n🗑️ EXPLICIT DELETION:`);
          console.log(`  - Deleting specific variant IDs: ${deleteIds.join(', ')}`);
        }
      }

      // Execute deletion if there are IDs to delete
      if (deleteIds.length > 0) {
        // Validate: Ensure at least 1 variant will remain after deletion
        const allExistingVariants = await ProductVariant.findAll({
          where: { productId: product.id },
          transaction,
        });

        const variantsToDelete = await ProductVariant.findAll({
          where: { productId: product.id, variant_id: { [Op.in]: deleteIds } },
          transaction,
        });

        const variantsAfterDeletion = allExistingVariants.length - variantsToDelete.length;

        if (variantsAfterDeletion < 1) {
          throw {
            error: "A product must have at least one variant.",
            status: 400,
          };
        }

        if (variantsToDelete.length > 0) {
          console.log(`  - Deleting: ${variantsToDelete.map(v => v.variant_id).join(', ')}`);
          console.log(`  - Variants after deletion: ${variantsAfterDeletion}`);

          // ✅ NEW VALIDATION: Check if variant is used ANYWHERE
          console.log(`\n🔍 Checking if variants are used anywhere...`);
          const variantDbIds = variantsToDelete.map(v => v.id);

          const { StoreProduct, WishlistItem, OrderItem, CartItem, Appointment, CatalogueProduct } =
            await import('../../../../shared/models/index.js');

          // Check all 6 places where variant might be used (with details)
          const { Store, Wishlist, Customer, Order, Cart, Catalogue } =
            await import('../../../../shared/models/index.js');

          const usageChecks = await Promise.all([
            // 1. Store Products with Store details
            StoreProduct.findAll({
              where: { variantId: { [Op.in]: variantDbIds } },
              include: [{ model: Store, as: 'store', attributes: ['id', 'storeDetails'] }],
              attributes: ['variantId', 'storeId'],
              transaction,
            }),
            // 2. Wishlist Items with Customer details
            WishlistItem.findAll({
              where: { variantId: { [Op.in]: variantDbIds } },
              include: [{
                model: Wishlist,
                as: 'wishlist',
                attributes: ['id', 'customerId'],
                include: [{ model: Customer, as: 'customer', attributes: ['id', 'name'] }]
              }],
              attributes: ['variantId', 'wishlistId'],
              transaction,
            }),
            // 3. Order Items with Order details
            OrderItem.findAll({
              where: { variantId: { [Op.in]: variantDbIds } },
              include: [{ model: Order, as: 'order', attributes: ['id', 'order_number'] }],
              attributes: ['variantId', 'orderId'],
              transaction,
            }),
            // 4. Cart Items with Customer details
            CartItem.findAll({
              where: { variantId: { [Op.in]: variantDbIds } },
              include: [{
                model: Cart,
                as: 'cart',
                attributes: ['id', 'customerId'],
                include: [{ model: Customer, as: 'customer', attributes: ['id', 'name'] }]
              }],
              attributes: ['variantId', 'cartId'],
              transaction,
            }),
            // 5. Appointments - check JSONB products array for variants
            // Note: Appointment.products is JSONB array, not a direct variantId column
            Appointment.findAll({
              attributes: ['id', 'staffId', 'customerId', 'products'],
              transaction,
            }),
            // 6. Catalogue Products with Catalogue details
            CatalogueProduct.findAll({
              where: { productId: { [Op.in]: variantsToDelete.map(v => v.productId) }, variantId: { [Op.ne]: null } },
              include: [{ model: Catalogue, as: 'catalogue', attributes: ['id', 'name'] }],
              attributes: ['variantId', 'catalogueId'],
              transaction,
            })
          ]);

          let [storeProducts, wishlistItems, orderItems, cartItems, appointments, catalogueProducts] = usageChecks;

          // Filter appointments: Appointment.products is JSONB array, check if variant is in it
          appointments = appointments.filter(apt =>
            apt.products && Array.isArray(apt.products) &&
            apt.products.some(p => variantDbIds.includes(p.variantId))
          );

          // Build detailed usage report with names and IDs
          const usageBreakdown = {};

          // 1. Stores: Store Name (ID: X)
          if (storeProducts.length > 0) {
            usageBreakdown.stores = storeProducts.map(sp =>
              `${sp.store?.storeDetails?.name || 'Unknown Store'} (ID: ${sp.storeId})`
            );
          }

          // 2. Wishlists: Customer Name (List ID: X, Y items)
          if (wishlistItems.length > 0) {
            const wishlistMap = {};
            wishlistItems.forEach(wi => {
              const custName = wi.wishlist?.customer?.name || 'Unknown Customer';
              if (!wishlistMap[custName]) {
                wishlistMap[custName] = [];
              }
              wishlistMap[custName].push(`List ID: ${wi.wishlistId}`);
            });
            usageBreakdown.wishlists = Object.entries(wishlistMap).map(
              ([custName, lists]) => `${custName} (${lists.join(', ')}, ${lists.length} item(s))`
            );
          }

          // 3. Orders: Order Number (ID: X)
          if (orderItems.length > 0) {
            usageBreakdown.orders = orderItems.map(oi =>
              `Order #${oi.order?.order_number || 'N/A'} (ID: ${oi.orderId})`
            );
          }

          // 4. Carts: Customer Name (Cart ID: X)
          if (cartItems.length > 0) {
            const cartMap = {};
            cartItems.forEach(ci => {
              const custName = ci.cart?.customer?.name || 'Unknown Customer';
              if (!cartMap[custName]) {
                cartMap[custName] = [];
              }
              cartMap[custName].push(`Cart ID: ${ci.cartId}`);
            });
            usageBreakdown.carts = Object.entries(cartMap).map(
              ([custName, carts]) => `${custName} (${carts.join(', ')})`
            );
          }

          // 5. Appointments: Appointment ID with Staff
          if (appointments.length > 0) {
            usageBreakdown.appointments = appointments.map(apt =>
              `Appointment ID: ${apt.id} (Staff: ${apt.staffId})`
            );
          }

          // 6. Catalogues: Catalogue Name (ID: X)
          if (catalogueProducts.length > 0) {
            usageBreakdown.catalogues = catalogueProducts.map(cp =>
              `${cp.catalogue?.name || 'Unknown Catalogue'} (ID: ${cp.catalogueId})`
            );
          }

          // Count usage
          const usageReport = {
            stores: storeProducts.length,
            wishlists: wishlistItems.length,
            orders: orderItems.length,
            carts: cartItems.length,
            appointments: appointments.length,
            catalogues: catalogueProducts.length,
          };

          const totalUsage = Object.values(usageReport).reduce((a, b) => a + b, 0);

          if (totalUsage > 0) {
            const usageSummary = Object.entries(usageReport)
              .filter(([_, count]) => count > 0)
              .map(([place, count]) => `${count} ${place}`)
              .join(', ');

            // Build detailed location info
            const locationDetails = Object.entries(usageBreakdown)
              .map(([place, items]) => `\n  ${place.toUpperCase()}: ${items.join(', ')}`)
              .join('');

            console.log(`⚠️ Variants in use: ${usageSummary}`);
            console.log(`📍 Details:${locationDetails}`);

            throw {
              error: `Cannot delete variant(s) - they are used in ${totalUsage} place(s). Please remove/unassign from all locations first.`,
              status: 400,
              details: {
                usage: usageReport,
                summary: `Found in: ${usageSummary}`,
                locations: usageBreakdown,
                breakdown: {
                  stores: storeProducts.length > 0 ? usageBreakdown.stores : null,
                  wishlists: wishlistItems.length > 0 ? usageBreakdown.wishlists : null,
                  orders: orderItems.length > 0 ? usageBreakdown.orders : null,
                  carts: cartItems.length > 0 ? usageBreakdown.carts : null,
                  appointments: appointments.length > 0 ? usageBreakdown.appointments : null,
                  catalogues: catalogueProducts.length > 0 ? usageBreakdown.catalogues : null,
                }
              }
            };
          }

          console.log(`✅ Variants not used anywhere - safe to delete`);

          variantsToDelete.forEach((vDel) => {
            if (Array.isArray(vDel.images))
              oldCloudinaryUrlsToDelete.push(...vDel.images);
            if (vDel.image) oldCloudinaryUrlsToDelete.push(vDel.image);
          });

          // Delete variants from DB
          await ProductVariant.destroy({
            where: {
              productId: product.id,
              variant_id: { [Op.in]: deleteIds },
            },
            transaction,
          });
        }
      }

      // 4. Update / Create Variants
      console.log(`\n🔄 VARIANT UPDATE LOOP - Processing ${variants.length} variants for product ID: ${product.id}`);
      for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        const files = variantFilesMap[i] || [];

        console.log(`\n  Variant ${i + 1}:`);
        console.log(`    - Variant ID (sent): ${v.variant_id}`);
        console.log(`    - Title: ${v.title}`);

        let existingVariant = null;
        if (v.variant_id) {
          // First try exact match with this product
          existingVariant = await ProductVariant.findOne({
            where: { productId: product.id, variant_id: String(v.variant_id) },
            transaction,
          });
          console.log(`    - Found in this product? ${existingVariant ? 'YES' : 'NO'}`);

          // ✅ VALIDATION: Ensure variant belongs to this product (prevent cross-product updates)
          if (!existingVariant) {
            // Check if variant exists in a DIFFERENT product
            const variantInOtherProduct = await ProductVariant.findOne({
              where: { variant_id: String(v.variant_id) },
              transaction,
            });
            if (variantInOtherProduct && variantInOtherProduct.productId !== product.id) {
              console.warn(`⚠️  OWNERSHIP VIOLATION: Variant ${v.variant_id} belongs to product ${variantInOtherProduct.productId}, not ${product.id}`);
              continue; // Skip this variant - ownership mismatch
            }
          }

          // If not found in this product, check if variant exists ANYWHERE
          if (!existingVariant) {
            const variantInDb = await ProductVariant.findOne({
              where: { variant_id: String(v.variant_id) },
              transaction,
            });
            if (variantInDb) {
              // Variant exists but belongs to different product - log warning
              console.warn(`⚠️  Variant ${v.variant_id} exists but belongs to product ID: ${variantInDb.productId} (you're trying to update product: ${product.id})`);
            }
            // For partial updates: skip this variant (don't throw error)
            // Frontend can still update product info and other variants
            continue; // Skip this variant
          }
        }

        let newVariantUrls = null;
        if (files.length > 0) {
          newVariantUrls = [];
          for (const file of files) {
            const uploadResult = await uploadImage(file, "variants");
            const url = uploadResult.url;
            newVariantUrls.push(url);
            allUploadedUrls.push(url);
          }
        }

        if (existingVariant) {
          // Update existing variant
          const varUpdateData = {};
          if (v.title !== undefined) varUpdateData.title = v.title;
          if (v.sku !== undefined) varUpdateData.sku = v.sku;
          if (v.barcode !== undefined) varUpdateData.barcode = v.barcode;
          if (v.size !== undefined) varUpdateData.size = v.size;
          if (v.description !== undefined)
            varUpdateData.description = v.description;
          if (v.inventory_policy !== undefined)
            varUpdateData.inventory_policy = v.inventory_policy;
          if (v.inventory_management !== undefined)
            varUpdateData.inventory_management = v.inventory_management;
          if (v.price !== undefined && v.price !== "" && v.price !== null)
            varUpdateData.price = Number(v.price);
          if (v.mrp !== undefined && v.mrp !== "" && v.mrp !== null)
            varUpdateData.mrp = Number(v.mrp);
          if (
            v.inventory_quantity !== undefined &&
            v.inventory_quantity !== "" &&
            v.inventory_quantity !== null
          ) {
            varUpdateData.inventory_quantity = Number(v.inventory_quantity);
          }

          // Handle variant images
          if (newVariantUrls) {
            // Files uploaded - delete old, use new
            if (Array.isArray(existingVariant.images))
              oldCloudinaryUrlsToDelete.push(...existingVariant.images);
            if (existingVariant.image)
              oldCloudinaryUrlsToDelete.push(existingVariant.image);

            varUpdateData.images = newVariantUrls;
            varUpdateData.image =
              newVariantUrls.length > 0
                ? JSON.stringify(newVariantUrls[0])
                : null;
          } else if (v.images !== undefined) {
            // Frontend explicitly sent images array (even if empty) → use it
            const explicitImages = Array.isArray(v.images) ? v.images : [];

            if (explicitImages.length === 0) {
              if (Array.isArray(existingVariant.images))
                oldCloudinaryUrlsToDelete.push(...existingVariant.images);
              if (existingVariant.image)
                oldCloudinaryUrlsToDelete.push(existingVariant.image);
            }

            varUpdateData.images = explicitImages;
            varUpdateData.image = explicitImages.length > 0 ? JSON.stringify(explicitImages[0]) : null;
          }
          // If neither files nor v.images → don't touch images (partial update)

          if (Object.keys(varUpdateData).length > 0) {
            await existingVariant.update(varUpdateData, { transaction });
          }
        } else {
          // Create new variant (variant_id is omitted)
          const resolvedVariantId = crypto.randomUUID();
          const firstVarImage =
            newVariantUrls && newVariantUrls.length > 0
              ? newVariantUrls[0]
              : null;

          console.log(`    - Creating NEW variant linked to product ID: ${product.id}`);
          await ProductVariant.create(
            {
              productId: product.id,
              brandId,
              variant_id: resolvedVariantId,
              title: v.title || `${product.title} Variant`,
              sku: v.sku || null,
              barcode: v.barcode || null,
              size: v.size || null,
              mrp:
                v.mrp !== "" && v.mrp !== null && v.mrp !== undefined
                  ? Number(v.mrp)
                  : null,
              price:
                v.price !== "" && v.price !== null && v.price !== undefined
                  ? Number(v.price)
                  : null,
              // image: firstVarImage,
              image: firstVarImage ? JSON.stringify(firstVarImage) : null,
              images: newVariantUrls || [],
              description: v.description || null,
              inventory_quantity:
                v.inventory_quantity !== undefined &&
                v.inventory_quantity !== "" &&
                v.inventory_quantity !== null
                  ? Number(v.inventory_quantity)
                  : 0,
              inventory_policy: v.inventory_policy || null,
              inventory_management: v.inventory_management || null,
            },
            { transaction },
          );
        }
      }

      // 5. Recalculate Product Inventory from remaining DB variants
      const remainingVariants = await ProductVariant.findAll({
        where: { productId: product.id },
        transaction,
      });

      const totalInventory = remainingVariants.reduce(
        (sum, r) => sum + (Number(r.inventory_quantity) || 0),
        0,
      );
      const inventoryStatus = totalInventory > 0 ? "in_stock" : "out_of_stock";

      await product.update(
        {
          inventory_quantity: totalInventory,
          inventory_status: inventoryStatus,
        },
        { transaction },
      );

      // Commit transaction
      await transaction.commit();

      // Post-commit cleanup: Delete old Cloudinary images ONLY after successful commit
      if (oldCloudinaryUrlsToDelete.length > 0) {
        await cleanupCloudinaryUrls(oldCloudinaryUrlsToDelete);
      }

      // Reload updated product with all variants
      const reloaded = await Product.findOne({
        where: { id: product.id },
        include: [{ model: ProductVariant, as: "variants" }],
        order: [[{ model: ProductVariant, as: "variants" }, "id", "ASC"]],
      });

      // Invalidate catalogue caches for this product
      try {
        const { Catalogue, CatalogueProduct } = await import('../../../../shared/models/index.js');
        const cataloguesWithThisProduct = await CatalogueProduct.findAll({
          where: { productId: product.id },
          attributes: ['catalogueId'],
          raw: true,
        });

        if (cataloguesWithThisProduct.length > 0) {
          const redisClient = await getRedisClient();
          const catalogueIds = cataloguesWithThisProduct.map(cp => cp.catalogueId);

          // Find all catalogue tokens and clear their cache
          const catalogues = await Catalogue.findAll({
            where: { id: { [Op.in]: catalogueIds } },
            attributes: ['shareToken'],
            raw: true,
          });

          for (const cat of catalogues) {
            if (cat.shareToken) {
              const cacheKey = `mgr:catalogues:token:${cat.shareToken}`;
              await redisClient.del(cacheKey);
              console.log(`✅ Cleared catalogue cache: ${cacheKey}`);
            }
          }
        }
      } catch (cacheErr) {
        console.error('⚠️ Cache invalidation error:', cacheErr?.message);
      }

      return { data: reloaded };
    } catch (error) {
      await transaction.rollback();

      // Cleanup any newly uploaded Cloudinary images on failure
      if (allUploadedUrls.length > 0) {
        await cleanupCloudinaryUrls(allUploadedUrls);
      }

      if (error.name === "SequelizeUniqueConstraintError") {
        const field = error.errors?.[0]?.path || "field";
        const value = error.errors?.[0]?.value || "";
        return {
          error: `Database unique constraint violation: ${field} '${value}' already exists for this brand.`,
          status: 400,
        };
      }

      if (error.error && error.status) {
        return error;
      }
      console.error("Update Single Product Error:", error);
      return { error: error.message || "Internal server error", status: 500 };
    }
  }

  static async updateProduct(
    productId,
    payload,
    productFiles,
    variantFilesMap,
    user,
  ) {
    if (
      user === undefined &&
      typeof productFiles === "object" &&
      !Array.isArray(productFiles) &&
      (productFiles.userId || productFiles.brandId)
    ) {
      user = productFiles;
      productFiles = [];
      variantFilesMap = {};
    }
    return this.updateSingleProduct(
      productId,
      payload,
      productFiles || [],
      variantFilesMap || {},
      user,
    );
  }

  static async updateAutoSyncSettings(payload, user) {
    const { autoSyncEnabled, syncInterval } = payload;
    const brandId = user?.brandId;

    if (!brandId) {
      return {
        error: "Brand ID is required (must be authenticated)",
        status: statusMaker.badRequest,
      };
    }

    if (autoSyncEnabled !== undefined && typeof autoSyncEnabled !== "boolean") {
      return {
        error: "autoSyncEnabled must be a boolean value",
        status: statusMaker.badRequest,
      };
    }

    if (
      syncInterval &&
      !["daily", "weekly", "monthly"].includes(syncInterval.toLowerCase())
    ) {
      return {
        error: "syncInterval must be either 'daily', 'weekly', or 'monthly'",
        status: statusMaker.badRequest,
      };
    }

    // Find integration by brandId from JWT token
    const integration = await Integration.findOne({ where: { brandId } });
    if (!integration) {
      return {
        error: "No integration found for your brand",
        status: statusMaker.notFound,
      };
    }

    if (autoSyncEnabled === true && integration.status !== "active") {
      return {
        error:
          "Auto sync can only be enabled when the integration status is active",
        status: statusMaker.badRequest,
      };
    }

    const updateFields = {};
    if (autoSyncEnabled !== undefined) {
      updateFields.autoSyncEnabled = autoSyncEnabled;
      updateFields.autoSyncEnabledAt = autoSyncEnabled ? new Date() : null;
    }
    if (syncInterval) {
      updateFields.syncInterval = syncInterval.toLowerCase();
    }

    await Integration.update(updateFields, { where: { brandId } });

    // Invalidate Redis integration cache
    const cacheKey = `integration:item:${integration.id}`;
    const redisClient = await getRedisClient();
    await redisClient.del(cacheKey);

    const updated = await Integration.findOne({ where: { brandId } });

    // Return clean response — exclude sensitive token field
    const { token, ...safeData } = updated.toJSON();
    return { data: safeData };
  }

  static async getSyncStatusByBrand(brandId) {
    if (!brandId) {
      return { error: "Brand ID is required", status: statusMaker.badRequest };
    }

    const integration = await Integration.findOne({ where: { brandId } });
    if (!integration) {
      return { data: { isInstalled: false } };
    }

    const { token, ...safeData } = integration.toJSON();
    return { data: { ...safeData, isInstalled: true } };
  }
}
