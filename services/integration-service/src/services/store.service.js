import { Op } from 'sequelize';
import axios from 'axios';
import { Store, User, StoreUser, CatalogueStore, Catalogue, PlanUsage, sequelize } from '../../../../shared/models/index.js';
import { generateStoreCode } from '../helper/generateStoreCode.js';
import { OlaMapsService, indiaBoundsError } from '../../../../shared/services/olaMaps.service.js';

const MASTER_SERVICE_URL =
  process.env.MASTER_SERVICE_URL ||
  (process.env.NODE_ENV === 'production'
    ? 'http://master-service-service'
    : `http://localhost:${process.env.MASTER_SERVICE_PORT || 3005}`);

const PlanUsageClient = {
  async canCreateStore(brandId) {
    try {
      // 1. Direct DB verification (fastest & 100% reliable)
      const usage = await PlanUsage.findOne({ where: { brandId } });
      if (!usage) {
        // If brand has no PlanUsage record, allow store creation by default
        return { allowed: true, remaining: null };
      }

      if (usage.status !== 'active') {
        return { allowed: false, error: `Plan is ${usage.status}. Please activate a plan to create stores.`, status: 403 };
      }

      if (usage.storeLimit === null || usage.storeLimit === undefined) {
        return { allowed: true, remaining: null };
      }

      const actualStoreCount = await Store.count({ where: { brandId } });
      const remaining = usage.storeLimit - actualStoreCount;
      if (remaining <= 0) {
        return { allowed: false, remaining: 0, error: 'Store limit reached for current plan', status: 403 };
      }
      return { allowed: true, remaining };
    } catch (err) {
      console.error('[PlanUsageClient.canCreateStore] direct DB check failed, attempting HTTP fallback:', err.message);
      try {
        const res = await axios.get(`${MASTER_SERVICE_URL}/api/master/plan-usage/store/check`, {
          params: { brandId },
          timeout: 5000,
        });
        return res.data?.data || { allowed: true };
      } catch (httpErr) {
        console.error('[PlanUsageClient.canCreateStore] fallback failed, allowing creation:', httpErr.message);
        return { allowed: true };
      }
    }
  },

  // Store create hone ke BAAD counter +1 — best-effort
  async consumeStore(brandId, userId) {
    try {
      const usage = await PlanUsage.findOne({ where: { brandId } });
      if (usage) {
        usage.storeUsed = (usage.storeUsed || 0) + 1;
        if (userId) usage.updatedBy = userId;
        await usage.save();
      }
    } catch (err) {
      console.error('[PlanUsageClient.consumeStore] failed (non-fatal):', err.message);
    }
  },

  // Store delete hone par ek slot free karo — best-effort
  async releaseStore(brandId) {
    try {
      const usage = await PlanUsage.findOne({ where: { brandId } });
      if (usage) {
        usage.storeUsed = Math.max(0, (usage.storeUsed || 0) - 1);
        await usage.save();
      }
    } catch (err) {
      console.error('[PlanUsageClient.releaseStore] failed (non-fatal):', err.message);
    }
  },
};

function toISTString(date) {
  if (!date) return null;
  const d = new Date(date);
  const tzOffset = 5.5 * 60 * 60 * 1000;
  const localTime = new Date(d.getTime() + tzOffset);
  return localTime.toISOString().slice(0, -1) + '+05:30';
}

function formatAssignedCatalogues(assignedCatalogues) {
  if (!Array.isArray(assignedCatalogues) || !assignedCatalogues.length) return [];
  return assignedCatalogues.map(acItem => {
    const catalogueObj = acItem.catalogue || {};
    return {
      catalogue: {
        id: acItem.catalogueId || catalogueObj.id || null,
        name: catalogueObj.name || null
      },
      assignedBy: acItem.assignedBy ? {
        id: acItem.assignedBy.id,
        name: acItem.assignedBy.name,
        email: acItem.assignedBy.email,
        phone: acItem.assignedBy.phone,
        userType: acItem.assignedBy.userType
      } : null,
      assignedAt: acItem.createdAt ? toISTString(acItem.createdAt) : null
    };
  });
}


async function getAssignedStoreIds(userId, defaultStoreId) {
  const assignments = await StoreUser.findAll({ where: { userId } });
  const storeIds = assignments.map(a => Number(a.storeId)).filter(Boolean);
  if (defaultStoreId) storeIds.push(Number(defaultStoreId));
  return [...new Set(storeIds)];
}

// ── OLA MAPS LOCATION HELPERS ──────────────────────────────────────────────
const TOP_LEVEL_LOCATION_KEYS = ['address', 'formattedAddress', 'latitude', 'longitude', 'placeId'];

function _extractLocationInputs(rawPayload) {
  let address = null;
  let latitude = undefined;
  let longitude = undefined;
  let placeId = null;
  let hasCoordInput = false;

  if (!rawPayload || typeof rawPayload !== 'object') {
    return { address: null, latitude: undefined, longitude: undefined, placeId: null, hasCoordInput: false };
  }

  // multipart/form-data me null/undefined values "null"/"undefined" string
  // ban kar aati hai — unhe "field nahi bheja" maano
  const payload = { ...rawPayload };
  TOP_LEVEL_LOCATION_KEYS.forEach((key) => {
    if (typeof payload[key] === 'string' && ['null', 'undefined'].includes(payload[key].trim().toLowerCase())) {
      delete payload[key];
    }
  });

  // 1. Address extraction (support top-level address, storeAddress string or object, and storeDetails)
  if (typeof payload.address === 'string' && payload.address.trim()) {
    address = payload.address.trim();
  } else if (typeof payload.formattedAddress === 'string' && payload.formattedAddress.trim()) {
    address = payload.formattedAddress.trim();
  } else if (typeof payload.storeAddress === 'string' && payload.storeAddress.trim()) {
    address = payload.storeAddress.trim();
  } else if (payload.storeAddress && typeof payload.storeAddress === 'object' && typeof payload.storeAddress.address === 'string' && payload.storeAddress.address.trim()) {
    address = payload.storeAddress.address.trim();
  } else if (payload.storeDetails?.addressDetails?.address && typeof payload.storeDetails.addressDetails.address === 'string' && payload.storeDetails.addressDetails.address.trim()) {
    address = payload.storeDetails.addressDetails.address.trim();
  }

  // 2. Place ID extraction (from top-level, storeAddress, or storeDetails)
  if (typeof payload.placeId === 'string' && payload.placeId.trim()) {
    placeId = payload.placeId.trim();
  } else if (typeof payload.storeAddress?.placeId === 'string' && payload.storeAddress.placeId.trim()) {
    placeId = payload.storeAddress.placeId.trim();
  } else if (typeof payload.storeDetails?.addressDetails?.placeId === 'string' && payload.storeDetails.addressDetails.placeId.trim()) {
    placeId = payload.storeDetails.addressDetails.placeId.trim();
  }

  // 3. Coordinates extraction
  const rawLat = payload.latitude !== undefined
    ? payload.latitude
    : (payload.storeAddress?.latitude !== undefined
      ? payload.storeAddress.latitude
      : payload.storeDetails?.addressDetails?.latitude);

  const rawLng = payload.longitude !== undefined
    ? payload.longitude
    : (payload.storeAddress?.longitude !== undefined
      ? payload.storeAddress.longitude
      : payload.storeDetails?.addressDetails?.longitude);

  if (rawLat !== undefined && rawLat !== null && String(rawLat).trim() !== '') {
    hasCoordInput = true;
    const num = Number(rawLat);
    if (isNaN(num) || num < -90 || num > 90) {
      return { coordError: 'Latitude must be a valid number between -90 and 90' };
    }
    latitude = num;
  }

  if (rawLng !== undefined && rawLng !== null && String(rawLng).trim() !== '') {
    hasCoordInput = true;
    const num = Number(rawLng);
    if (isNaN(num) || num < -180 || num > 180) {
      return { coordError: 'Longitude must be a valid number between -180 and 180' };
    }
    longitude = num;
  }

  if (hasCoordInput && (latitude === undefined || longitude === undefined)) {
    return { coordError: 'Both latitude and longitude are required when providing coordinates' };
  }

  // Frontend se aaye coordinates bina API call ke save hote hai — isliye
  // yahi check karo ki wo India me hai aur ulte (lng, lat) nahi bheje gaye.
  if (hasCoordInput) {
    const boundsError = indiaBoundsError(latitude, longitude);
    if (boundsError) return { coordError: boundsError };
  }

  return { address, latitude, longitude, placeId, hasCoordInput };
}

async function _resolveLocationForCreate(payload) {
  const extracted = _extractLocationInputs(payload);
  if (extracted.coordError) {
    return { error: extracted.coordError, status: 400 };
  }

  const { address, latitude, longitude, placeId, hasCoordInput } = extracted;
  const hasAddress = Boolean(address && address.trim());

  // 1. FRONTEND SELECTED LOCATION:
  // If address + latitude + longitude are provided from frontend autocomplete/picker:
  // - Treat the frontend-selected coordinates as authoritative.
  // - Do NOT call OLA Geocoding API again (0 API calls).
  // - Save the exact latitude, longitude, address and placeId received from frontend.
  if (hasAddress && hasCoordInput) {
    return {
      latitude,
      longitude,
      formattedAddress: address,
      placeId: placeId || null,
      hasLocation: true,
      apiCallMade: false,
    };
  }

  // 2. ONLY ADDRESS PROVIDED (Fallback):
  // - Use OLA Geocoding API as fallback.
  // - Resolve latitude/longitude from the address.
  if (hasAddress) {
    const geoRes = await OlaMapsService.geocodeAddress(address);
    if (geoRes.error) {
      return { error: geoRes.error, status: geoRes.status };
    }
    return {
      latitude: geoRes.data.latitude,
      longitude: geoRes.data.longitude,
      // User ka likha address hi rakho — OLA ka best match kabhi-kabhi paas
      // ki kisi business ka naam hota hai; sirf coordinates OLA se lo
      formattedAddress: address,
      placeId: placeId || geoRes.data.placeId || null,
      hasLocation: true,
      apiCallMade: true,
    };
  }

  // 3. ONLY COORDINATES PROVIDED (GPS / Pin without address):
  // - Use OLA Reverse Geocoding API to resolve the address.
  if (hasCoordInput) {
    const revRes = await OlaMapsService.reverseGeocode(latitude, longitude);
    if (revRes.error) {
      return { error: revRes.error, status: revRes.status };
    }
    return {
      latitude: revRes.data.latitude,
      longitude: revRes.data.longitude,
      formattedAddress: revRes.data.address,
      placeId: placeId || revRes.data.placeId || null,
      hasLocation: true,
      apiCallMade: true,
    };
  }

  return {
    latitude: null,
    longitude: null,
    formattedAddress: null,
    placeId: null,
    hasLocation: false,
    apiCallMade: false,
  };
}

async function _resolveLocationForUpdate(payload, currentStore) {
  const extracted = _extractLocationInputs(payload);
  if (extracted.coordError) {
    return { error: extracted.coordError, status: 400 };
  }

  const { address, latitude, longitude, placeId, hasCoordInput } = extracted;

  const currentAddr = currentStore.formattedAddress || currentStore.storeDetails?.addressDetails?.address || '';
  const currentLat = currentStore.latitude !== null && currentStore.latitude !== undefined
    ? Number(currentStore.latitude)
    : (currentStore.storeDetails?.addressDetails?.latitude !== undefined && currentStore.storeDetails.addressDetails.latitude !== null
      ? Number(currentStore.storeDetails.addressDetails.latitude)
      : null);
  const currentLng = currentStore.longitude !== null && currentStore.longitude !== undefined
    ? Number(currentStore.longitude)
    : (currentStore.storeDetails?.addressDetails?.longitude !== undefined && currentStore.storeDetails.addressDetails.longitude !== null
      ? Number(currentStore.storeDetails.addressDetails.longitude)
      : null);

  const hasIncomingAddress = Boolean(address && address.trim());

  // 1. FRONTEND SELECTED LOCATION:
  // If address + latitude + longitude are provided:
  // - Treat frontend-selected coordinates as authoritative.
  // - Do NOT call OLA Geocoding API again (0 API calls!).
  // - Preserve exact selected address, coordinates, and placeId from the frontend.
  if (hasIncomingAddress && hasCoordInput) {
    // Nayi location select hui ho to purane location ka placeId mat chipkao
    const sameLocation = currentLat !== null && currentLng !== null
      && Math.abs(latitude - currentLat) <= 0.000001
      && Math.abs(longitude - currentLng) <= 0.000001
      && address.trim().toLowerCase() === String(currentAddr).trim().toLowerCase();
    return {
      latitude,
      longitude,
      formattedAddress: address,
      placeId: placeId || (sameLocation ? currentStore.placeId : null) || null,
      hasLocation: true,
      apiCallMade: false,
    };
  }

  // 2. ONLY ADDRESS PROVIDED (Fallback):
  // - Use OLA Geocoding API as fallback if address changed or coordinates are missing.
  // - Never overwrite valid frontend-selected coordinates by re-geocoding the same address!
  if (hasIncomingAddress) {
    const addressChanged = address.trim().toLowerCase() !== String(currentAddr).trim().toLowerCase();
    if (addressChanged || currentLat === null || currentLng === null) {
      const geoRes = await OlaMapsService.geocodeAddress(address);
      if (geoRes.error) {
        return { error: geoRes.error, status: geoRes.status };
      }
      return {
        latitude: geoRes.data.latitude,
        longitude: geoRes.data.longitude,
        // User ka likha address hi rakho — OLA ka best match kabhi-kabhi paas
        // ki kisi business ka naam hota hai; sirf coordinates OLA se lo
        formattedAddress: address,
        placeId: placeId || geoRes.data.placeId || currentStore.placeId || null,
        hasLocation: true,
        apiCallMade: true,
      };
    }

    // Address hasn't changed, and valid coordinates already exist:
    // Do NOT re-geocode! Preserve existing coordinates!
    return {
      latitude: currentLat,
      longitude: currentLng,
      formattedAddress: currentStore.formattedAddress || currentAddr || null,
      placeId: placeId || currentStore.placeId || null,
      hasLocation: currentLat !== null && currentLng !== null,
      apiCallMade: false,
    };
  }

  // 3. ONLY COORDINATES PROVIDED (GPS / Pin without address):
  // - Use OLA Reverse Geocoding API to resolve the address.
  if (hasCoordInput) {
    const coordsChanged = (
      currentLat === null || currentLng === null ||
      Math.abs(latitude - currentLat) > 0.000001 ||
      Math.abs(longitude - currentLng) > 0.000001
    );

    if (coordsChanged || !currentAddr) {
      const revRes = await OlaMapsService.reverseGeocode(latitude, longitude);
      if (revRes.error) {
        return { error: revRes.error, status: revRes.status };
      }
      return {
        latitude: revRes.data.latitude,
        longitude: revRes.data.longitude,
        formattedAddress: revRes.data.address,
        placeId: placeId || revRes.data.placeId || currentStore.placeId || null,
        hasLocation: true,
        apiCallMade: true,
      };
    }

    return {
      latitude: currentLat,
      longitude: currentLng,
      formattedAddress: currentStore.formattedAddress || currentAddr || null,
      placeId: placeId || currentStore.placeId || null,
      hasLocation: currentLat !== null && currentLng !== null,
      apiCallMade: false,
    };
  }

  // 4. NO LOCATION CHANGE AT ALL (e.g. updating store name, banner):
  // ZERO OLA API calls!
  return {
    latitude: currentLat,
    longitude: currentLng,
    formattedAddress: currentStore.formattedAddress || currentAddr || null,
    placeId: placeId || currentStore.placeId || null,
    hasLocation: currentLat !== null && currentLng !== null,
    apiCallMade: false,
  };
}

export class StoreService {

  static async createStore(payload, user) {
    const {
      storeName,
      storeEmail,
      storePhone,
      storeBanner,
      storeAddress,
      managerEmail,
      managerEmails,
      staffDetails
    } = payload;

    const brandId = user?.brandId;
    const parentId = user?.parentId;

    if (!brandId) {
      return { error: 'Brand ID is required (must be authenticated)', status: 400 };
    }

    // 1. Required fields & Format validation
    if (!storeName || !storeName.trim()) {
      return { error: 'Store name is required', status: 400 };
    }
    const normalizedName = storeName.trim();

    if (!storeEmail || !storeEmail.trim()) {
      return { error: 'Store email is required', status: 400 };
    }
    const normalizedEmail = storeEmail.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return { error: 'Please provide a valid store email address', status: 400 };
    }

    if (!storePhone || !storePhone.trim()) {
      return { error: 'Store phone is required', status: 400 };
    }
    const normalizedPhone = storePhone.trim();
    const digitsOnly = normalizedPhone.replace(/\D/g, '');
    const phonePattern = /^\+?[0-9\s\-()]{10,20}$/;
    if (!phonePattern.test(normalizedPhone) || digitsOnly.length < 10 || digitsOnly.length > 15) {
      return { error: 'Please provide a valid phone number (10-15 digits).', status: 400 };
    }

    // 2. Plan ke store limit ke against check karo — bina limit ke aage nahi badhne dena
    const storeCheck = await PlanUsageClient.canCreateStore(brandId);
    if (!storeCheck.allowed) {
      return { error: storeCheck.error || 'Store limit reached for current plan', status: storeCheck.status || 403 };
    }

    // 3. Unique email and phone checks for this brand
    const existingEmail = await Store.findOne({
      where: { brandId, storeEmail: normalizedEmail }
    });
    if (existingEmail) {
      return { error: `Store with email '${normalizedEmail}' already exists for this brand`, status: 400 };
    }

    const existingPhone = await Store.findOne({
      where: { brandId, storePhone: normalizedPhone }
    });
    if (existingPhone) {
      return { error: `Store with phone '${normalizedPhone}' already exists for this brand`, status: 400 };
    }


    // Auto generate unique storeCode with retry mechanism
    let storeCode;
    let isUnique = false;
    let attempts = 0;
    while (!isUnique && attempts < 10) {
      storeCode = generateStoreCode();
      const existingCode = await Store.findOne({ where: { storeCode } });
      if (!existingCode) isUnique = true;
      attempts++;
    }
    if (!isUnique) {
      return { error: 'Failed to generate a unique store code. Please try again.', status: 500 };
    }

    // Resolve staff details
    const staffDetailsArray = [];
    if (Array.isArray(staffDetails)) {
      for (const email of staffDetails) {
        const userDetails = await User.findOne({ where: { email } });
        if (userDetails) {
          if (userDetails.userType !== 'staff') {
            return { error: `User with email ${email} is not of user type staff`, status: 400 };
          }
          staffDetailsArray.push({
            userId: userDetails.id,
            userName: userDetails.name,
            userEmail: userDetails.email,
          });
        } else {
          // console.log(`[Store Creation] No staff user found for email: ${email}`);
          return {
            error: `Staff with email '${email}' not found`,
            status: 404
          };
        }
      }
    }

    // Resolve manager details (support both managerEmail and managerEmails)
    const managerEmailsArray = Array.isArray(managerEmails)
      ? managerEmails
      : (managerEmail ? [managerEmail] : []);

    const managerDetailsArray = [];
    for (const email of managerEmailsArray) {
      const manager = await User.findOne({ where: { email } });
      if (manager) {
        if (manager.userType !== 'admin') {
          return { error: `User with email ${email} is not of user type admin`, status: 400 };
        }
        managerDetailsArray.push({
          managerId: manager.id,
          managerName: manager.name,
          managerEmail: manager.email,
        });
      } else {
        // console.log(`[Store Creation] No manager user found for email: ${email}`);
        return {
          error: `Manager with email '${email}' not found`,
          status: 404
        };
      }
    }

    // Resolve location via OLA Maps (Geocoding / Reverse Geocoding)
    const resolvedLocation = await _resolveLocationForCreate(payload);
    if (resolvedLocation.error) {
      return { error: resolvedLocation.error, status: resolvedLocation.status };
    }

    const store = await Store.create({
      storeCode,
      storeEmail: normalizedEmail,
      storePhone: normalizedPhone,
      storeDetails: {
        name: normalizedName,
        banner: storeBanner || null,
        addressDetails: {
          address: resolvedLocation.formattedAddress || (typeof storeAddress === 'string' ? storeAddress : storeAddress?.address) || payload.address || null,
          city: storeAddress?.city || null,
          province: storeAddress?.province || null,
          zip: storeAddress?.zip || null,
          country: storeAddress?.country || null,
          province_code: storeAddress?.province_code || null,
          country_code: storeAddress?.country_code || null,
          latitude: resolvedLocation.latitude !== null ? resolvedLocation.latitude : null,
          longitude: resolvedLocation.longitude !== null ? resolvedLocation.longitude : null,
          placeId: resolvedLocation.placeId || null,
        },
      },
      latitude: resolvedLocation.latitude,
      longitude: resolvedLocation.longitude,
      formattedAddress: resolvedLocation.formattedAddress,
      placeId: resolvedLocation.placeId,
      brandId,
      parentId: parentId || null,
      managerDetails: managerDetailsArray,
      staffDetails: staffDetailsArray,
      createdBy: user?.id || user?.userId || null,
      updatedBy: user?.id || user?.userId || null,
    });

    // Store create ho gaya — ab plan usage counter +1 badhao
    await PlanUsageClient.consumeStore(brandId, user?.id || user?.userId);

    const storeJson = store.toJSON();
    storeJson.name = normalizedName;  // ← Include name for notifications
    return { data: storeJson };
  }

  static async updateStore(payload, user) {
    let {
      id,
      storeName,
      storeEmail,
      storePhone,
      storeBanner,
      storeAddress,
      storeDetails,
      managerEmail,
      managerEmails,
      staffDetails
    } = payload;

    const brandId = user?.brandId;

    if (!id) {
      return { error: 'Store ID (id) is required', status: 400 };
    }

    const store = await Store.findOne({ where: { id: parseInt(id, 10), brandId } });
    if (!store) {
      return { error: 'Store not found', status: 404 };
    }

    // 1. Validate & Normalize Store Email if provided
    let normalizedEmail;
    if (storeEmail !== undefined && storeEmail !== null) {
      if (typeof storeEmail === 'string' && !storeEmail.trim()) {
        return { error: 'Store email cannot be empty', status: 400 };
      }
      normalizedEmail = storeEmail.trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(normalizedEmail)) {
        return { error: 'Please provide a valid store email address', status: 400 };
      }
      if (normalizedEmail !== store.storeEmail) {
        const existingEmail = await Store.findOne({
          where: {
            brandId,
            storeEmail: normalizedEmail,
            id: { [Op.ne]: store.id }
          }
        });
        if (existingEmail) {
          return { error: `Store email '${normalizedEmail}' already exists.`, status: 400 };
        }
      }
    }

    // 2. Validate & Normalize Store Phone if provided
    let normalizedPhone;
    if (storePhone !== undefined && storePhone !== null) {
      if (typeof storePhone === 'string' && !storePhone.trim()) {
        return { error: 'Store phone cannot be empty', status: 400 };
      }
      normalizedPhone = storePhone.trim();
      const digitsOnly = normalizedPhone.replace(/\D/g, '');
      const phonePattern = /^\+?[0-9\s\-()]{10,20}$/;
      if (!phonePattern.test(normalizedPhone) || digitsOnly.length < 10 || digitsOnly.length > 15) {
        return { error: 'Please provide a valid phone number (10-15 digits).', status: 400 };
      }
      if (normalizedPhone !== store.storePhone) {
        const existingPhone = await Store.findOne({
          where: {
            brandId,
            storePhone: normalizedPhone,
            id: { [Op.ne]: store.id }
          }
        });
        if (existingPhone) {
          return { error: `Store with phone '${normalizedPhone}' already exists for this brand`, status: 400 };
        }
      }
    }

    // 3. Normalize Store Name if provided
    let normalizedName;
    if (storeName !== undefined && storeName !== null) {
      if (typeof storeName === 'string' && !storeName.trim()) {
        return { error: 'Store name cannot be empty', status: 400 };
      }
      normalizedName = storeName.trim();
    }

    // 4. Resolve location via OLA Maps (Change detection, Scenarios 1-4)
    const resolvedLocation = await _resolveLocationForUpdate(payload, store);
    if (resolvedLocation.error) {
      return { error: resolvedLocation.error, status: resolvedLocation.status };
    }

    // 5. Prepare updated storeDetails JSONB (Partial updates, clean JSONB structure)
    let updatedStoreDetails = store.storeDetails ? { ...store.storeDetails } : {};

    delete updatedStoreDetails.email;
    delete updatedStoreDetails.phone;
    if (updatedStoreDetails.addressDetails) {
      delete updatedStoreDetails.addressDetails.phone;
    }

    if (normalizedName !== undefined) {
      updatedStoreDetails.name = normalizedName;
    }
    if (storeBanner !== undefined) {
      // updatedStoreDetails.banner = storeBanner;
      updatedStoreDetails.banner =
        typeof storeBanner === "string"
          ? storeBanner.trim()
          : storeBanner;
    }

    if (storeAddress !== undefined && storeAddress !== null) {
      const currentAddr = updatedStoreDetails.addressDetails || {};
      const addrObj = typeof storeAddress === 'object' ? storeAddress : {};
      updatedStoreDetails.addressDetails = {
        address: resolvedLocation.formattedAddress || (addrObj.address !== undefined ? addrObj.address : (currentAddr.address || null)),
        city: addrObj.city !== undefined ? addrObj.city : (currentAddr.city || null),
        province: addrObj.province !== undefined ? addrObj.province : (currentAddr.province || null),
        zip: addrObj.zip !== undefined ? addrObj.zip : (currentAddr.zip || null),
        country: addrObj.country !== undefined ? addrObj.country : (currentAddr.country || null),
        province_code: addrObj.province_code !== undefined ? addrObj.province_code : (currentAddr.province_code || null),
        country_code: addrObj.country_code !== undefined ? addrObj.country_code : (currentAddr.country_code || null),
        latitude: resolvedLocation.latitude !== null ? resolvedLocation.latitude : (currentAddr.latitude ?? null),
        longitude: resolvedLocation.longitude !== null ? resolvedLocation.longitude : (currentAddr.longitude ?? null),
        placeId: resolvedLocation.placeId !== undefined ? resolvedLocation.placeId : (currentAddr.placeId || null),
      };
    } else if (resolvedLocation.apiCallMade || payload.address !== undefined || payload.latitude !== undefined || payload.longitude !== undefined || payload.placeId !== undefined) {
      const currentAddr = updatedStoreDetails.addressDetails || {};
      updatedStoreDetails.addressDetails = {
        ...currentAddr,
        address: resolvedLocation.formattedAddress || currentAddr.address || null,
        latitude: resolvedLocation.latitude !== null ? resolvedLocation.latitude : (currentAddr.latitude ?? null),
        longitude: resolvedLocation.longitude !== null ? resolvedLocation.longitude : (currentAddr.longitude ?? null),
        placeId: resolvedLocation.placeId !== undefined ? resolvedLocation.placeId : (currentAddr.placeId || null),
      };
    }

    if (storeDetails !== undefined && typeof storeDetails === 'object' && storeDetails !== null) {
      if (storeDetails.name !== undefined) updatedStoreDetails.name = storeDetails.name.trim();
      if (storeDetails.banner !== undefined) updatedStoreDetails.banner = storeDetails.banner.trim();
      if (storeDetails.addressDetails !== undefined && typeof storeDetails.addressDetails === 'object') {
        const currentAddr = updatedStoreDetails.addressDetails || {};
        updatedStoreDetails.addressDetails = {
          ...currentAddr,
          ...storeDetails.addressDetails,
          ...(resolvedLocation.latitude !== null && resolvedLocation.latitude !== undefined && { latitude: resolvedLocation.latitude }),
          ...(resolvedLocation.longitude !== null && resolvedLocation.longitude !== undefined && { longitude: resolvedLocation.longitude }),
          ...(resolvedLocation.formattedAddress && { address: resolvedLocation.formattedAddress }),
          ...(resolvedLocation.placeId && { placeId: resolvedLocation.placeId }),
        };
        delete updatedStoreDetails.addressDetails.phone;
      }
      delete updatedStoreDetails.email;
      delete updatedStoreDetails.phone;
    }

    // 5. Manager details resolution if provided
    let updatedManagerDetails = store.managerDetails || [];
    if (managerEmails !== undefined || managerEmail !== undefined) {
      const inputEmails = managerEmails !== undefined
        ? managerEmails
        : (managerEmail ? [managerEmail] : []);

      if (inputEmails === null) {
        updatedManagerDetails = [];
      } else if (Array.isArray(inputEmails)) {
        const resolvedManagers = [];
        for (const email of inputEmails) {
          const manager = await User.findOne({ where: { email } });
          if (manager) {
            if (manager.userType !== 'admin') {
              return { error: `User with email ${email} is not of user type admin`, status: 400 };
            }
            resolvedManagers.push({
              managerId: manager.id,
              managerName: manager.name,
              managerEmail: manager.email,
            });
          } else {
            // console.log(`[Store Update] No manager user found for email: ${email}`);
            return {
              error: `Manager with email '${email}' not found`,
              status: 404
            };
          }
        }
        updatedManagerDetails = resolvedManagers;
      }
    }

    // 6. Staff details resolution if provided
    let updatedStaffDetails = store.staffDetails;
    if (staffDetails !== undefined) {
      if (staffDetails === null) {
        updatedStaffDetails = [];
      } else if (Array.isArray(staffDetails)) {
        const staffDetailsArray = [];
        for (const email of staffDetails) {
          const userDetails = await User.findOne({ where: { email } });
          if (userDetails) {
            if (userDetails.userType !== 'staff') {
              return { error: `User with email ${email} is not of user type staff`, status: 400 };
            }
            staffDetailsArray.push({
              userId: userDetails.id,
              userName: userDetails.name,
              userEmail: userDetails.email,
            });
          } else {
            // console.log(`[Store Update] No staff user found for email: ${email}`);
            return {
              error: `Staff with email '${email}' not found`,
              status: 404
            };
          }
        }
        updatedStaffDetails = staffDetailsArray;
      }
    }

    await Store.update({
      ...(normalizedEmail !== undefined && { storeEmail: normalizedEmail }),
      ...(normalizedPhone !== undefined && { storePhone: normalizedPhone }),
      storeDetails: updatedStoreDetails,
      managerDetails: updatedManagerDetails,
      staffDetails: updatedStaffDetails,
      latitude: resolvedLocation.latitude,
      longitude: resolvedLocation.longitude,
      formattedAddress: resolvedLocation.formattedAddress,
      placeId: resolvedLocation.placeId,
      updatedBy: user?.userId || user?.id || null
    }, {
      where: { id: store.id, brandId }
    });

    const updated = await Store.findOne({ where: { id: store.id, brandId } });
    const updatedJson = updated.toJSON();
    updatedJson.name = updated.storeDetails?.name || null;  // ← Include name for notifications
    return { data: updatedJson };
  }

  static async getStoreById(storeId, user) {
    const brandId = user?.brandId;
    const isBrandLevel = user?.userType === 'super_admin' || user?.userType === 'ens';

    if (!isBrandLevel && user?.userId) {
      const assignedStoreIds = await getAssignedStoreIds(user.userId, user.storeId);
      if (!assignedStoreIds.includes(Number(storeId))) {
        return { error: 'Access denied: You are not assigned to this store', status: 403 };
      }
    }

    const store = await Store.findOne({
      where: { id: storeId, brandId },
      include: [
        {
          model: CatalogueStore,
          as: 'assignedCatalogues',
          attributes: ['id', 'catalogueId', 'brandId', 'createdBy', 'createdAt'],
          required: false,
          include: [
            {
              model: Catalogue,
              as: 'catalogue',
              attributes: ['id', 'name'],
              required: false,
            },
            {
              model: User,
              as: 'assignedBy',
              attributes: ['id', 'name', 'email', 'phone', 'userType'],
              required: false,
            }
          ]
        }
      ]
    });

    if (!store) {
      return { error: 'Store not found', status: 404 };
    }

    const storeJson = store.toJSON();
    storeJson.assignedCatalogues = formatAssignedCatalogues(storeJson.assignedCatalogues);

    return { data: storeJson };
  }

  static async getStoresByBrandIdAll(user, payload = {}) {
    const { search } = payload || {};
    const brandId = user?.brandId;
    const isBrandLevel = user?.userType === 'super_admin' || user?.userType === 'ens';

    const whereClause = { brandId };
    if (!isBrandLevel && user?.userId) {
      const assignedStoreIds = await getAssignedStoreIds(user.userId, user.storeId);
      whereClause.id = { [Op.in]: assignedStoreIds };
    }

    const searchKeyword = typeof search === 'string' ? search.trim() : '';
    if (searchKeyword) {
      const searchPattern = `%${searchKeyword}%`;
      whereClause[Op.or] = [
        { storeCode: { [Op.iLike]: searchPattern } },
        { storeEmail: { [Op.iLike]: searchPattern } },
        { storePhone: { [Op.iLike]: searchPattern } },
        sequelize.where(sequelize.json('storeDetails.name'), { [Op.iLike]: searchPattern }),
        sequelize.where(sequelize.json('storeDetails.addressDetails.city'), { [Op.iLike]: searchPattern }),
        sequelize.where(sequelize.json('storeDetails.addressDetails.province'), { [Op.iLike]: searchPattern }),
      ];
    }

    const { count, rows } = await Store.findAndCountAll({
      where: whereClause,
      distinct: true,
      include: [
        {
          model: CatalogueStore,
          as: 'assignedCatalogues',
          attributes: ['id', 'catalogueId', 'brandId', 'createdBy', 'createdAt'],
          required: false,
          include: [
            {
              model: Catalogue,
              as: 'catalogue',
              attributes: ['id', 'name'],
              required: false,
            },
            {
              model: User,
              as: 'assignedBy',
              attributes: ['id', 'name', 'email', 'phone', 'userType'],
              required: false,
            }
          ]
        }
      ],
      order: [['createdAt', 'DESC']]
    });

    const formattedRows = rows.map(r => {
      const json = r.toJSON();
      json.assignedCatalogues = formatAssignedCatalogues(json.assignedCatalogues);
      return json;
    });

    return { data: { stores: formattedRows, totalCount: count } };
  }

  static async getStoresByBrandIdPaginated(payload, user) {
    const { page = 1, limit = 10, search } = payload || {};
    const brandId = user?.brandId;
    const isBrandLevel = user?.userType === 'super_admin' || user?.userType === 'ens';

    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 10;
    const offset = (pageNum - 1) * limitNum;

    const whereClause = { brandId };
    if (!isBrandLevel && user?.userId) {
      const assignedStoreIds = await getAssignedStoreIds(user.userId, user.storeId);
      whereClause.id = { [Op.in]: assignedStoreIds };
    }

    const searchKeyword = typeof search === 'string' ? search.trim() : '';
    if (searchKeyword) {
      const searchPattern = `%${searchKeyword}%`;
      whereClause[Op.or] = [
        { storeCode: { [Op.iLike]: searchPattern } },
        { storeEmail: { [Op.iLike]: searchPattern } },
        { storePhone: { [Op.iLike]: searchPattern } },

        sequelize.where(sequelize.json('storeDetails.name'), { [Op.iLike]: searchPattern }),
        sequelize.where(sequelize.json('storeDetails.addressDetails.city'), { [Op.iLike]: searchPattern }),
        sequelize.where(sequelize.json('storeDetails.addressDetails.province'), { [Op.iLike]: searchPattern }),
      ];
    }

    const { count, rows } = await Store.findAndCountAll({
      where: whereClause,
      distinct: true,
      include: [
        {
          model: CatalogueStore,
          as: 'assignedCatalogues',
          attributes: ['id', 'catalogueId', 'brandId', 'createdBy', 'createdAt'],
          required: false,
          include: [
            {
              model: Catalogue,
              as: 'catalogue',
              attributes: ['id', 'name'],
              required: false,
            },
            {
              model: User,
              as: 'assignedBy',
              attributes: ['id', 'name', 'email', 'phone', 'userType'],
              required: false,
            }
          ]
        }
      ],
      order: [['createdAt', 'DESC']],
      limit: limitNum,
      offset: offset,
    });

    const formattedRows = rows.map(r => {
      const json = r.toJSON();
      json.assignedCatalogues = formatAssignedCatalogues(json.assignedCatalogues);
      return json;
    });

    const totalPages = Math.ceil(count / limitNum);

    return {
      data: {
        stores: formattedRows,
        pagination: {
          totalItems: count,
          totalPages,
          currentPage: pageNum,
          pageSize: limitNum,
        }
      }
    };
  }

  static async deleteStore(storeObjId, user) {
    const brandId = user?.brandId;

    const store = await Store.findOne({ where: { id: storeObjId, brandId } });
    if (!store) {
      return { error: 'Store not found', status: 404 };
    }

    await Store.destroy({ where: { id: storeObjId, brandId } });

    // Store delete ho gaya — ek slot free karo
    await PlanUsageClient.releaseStore(brandId);

    return { data: null };
  }

  static async deleteStores(storeObjIds, user) {
    const brandId = user?.brandId;

    if (!Array.isArray(storeObjIds) || storeObjIds.length === 0) {
      return { error: 'Invalid input. Please provide an array of store IDs.', status: 400 };
    }

    const deletedCount = await Store.destroy({
      where: {
        id: { [Op.in]: storeObjIds },
        brandId
      }
    });

    if (deletedCount === 0) {
      return { error: 'No stores found matching the provided IDs.', status: 404 };
    }

    // Har delete hui store ke liye ek-ek slot free karo
    for (let i = 0; i < deletedCount; i++) {
      await PlanUsageClient.releaseStore(brandId);
    }

    return { data: { deletedCount } };
  }

  // ── Manager Management ──────────────────────────

  static async assignManager(payload, user) {
    const { storeId, storeIds, managerEmail, managerEmails, assignments } = payload;
    const brandId = user?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required', status: 400 };
    }

    const transaction = await sequelize.transaction();
    try {
      const resolveManagerList = async (emails) => {
        if (!Array.isArray(emails)) return [];
        const resolved = [];
        for (const email of emails) {
          const managerUser = await User.findOne({ where: { email }, transaction });
          if (managerUser) {
            if (managerUser.userType !== 'admin') {
              throw { error: `User with email ${email} is not of user type admin`, status: 400 };
            }
            resolved.push({
              managerId: managerUser.id,
              managerName: managerUser.name,
              managerEmail: managerUser.email,
            });
          }
        }
        return resolved;
      };

      // Case A: Assignments array passed (Bulk custom assignment)
      if (Array.isArray(assignments) && assignments.length > 0) {
        for (const assign of assignments) {
          const emails = Array.isArray(assign.managerEmails)
            ? assign.managerEmails
            : (assign.managerEmail ? [assign.managerEmail] : []);

          const resolvedManagers = await resolveManagerList(emails);
          const store = await Store.findOne({ where: { id: assign.storeId, brandId }, transaction });
          if (!store) {
            await transaction.rollback();
            return { error: `Store with ID ${assign.storeId} not found`, status: 404 };
          }

          const existingManagers = store.managerDetails || [];
          const merged = [...existingManagers];
          for (const newMgr of resolvedManagers) {
            if (!merged.some(em => em.managerEmail === newMgr.managerEmail)) {
              merged.push(newMgr);
            }
          }

          await Store.update(
            { managerDetails: merged },
            { where: { id: assign.storeId, brandId }, transaction }
          );
        }
        await transaction.commit();
        return { data: { success: true, message: `${assignments.length} assignments processed.` } };
      }

      const emailsToAssign = Array.isArray(managerEmails)
        ? managerEmails
        : (managerEmail ? [managerEmail] : []);

      // Case B: Single manager assigned to multiple stores (Bulk storeIds)
      if (Array.isArray(storeIds) && storeIds.length > 0) {
        const resolvedManagers = await resolveManagerList(emailsToAssign);
        const stores = await Store.findAll({ where: { id: { [Op.in]: storeIds }, brandId }, transaction });

        for (const store of stores) {
          const existingManagers = store.managerDetails || [];
          const merged = [...existingManagers];
          for (const newMgr of resolvedManagers) {
            if (!merged.some(em => em.managerEmail === newMgr.managerEmail)) {
              merged.push(newMgr);
            }
          }
          await Store.update(
            { managerDetails: merged },
            { where: { id: store.id, brandId }, transaction }
          );
        }
        await transaction.commit();
        return { data: { success: true } };
      }

      // Case C: Single manager assigned to single store (storeId)
      if (storeId) {
        const resolvedManagers = await resolveManagerList(emailsToAssign);
        const store = await Store.findOne({ where: { id: storeId, brandId }, transaction });
        if (!store) {
          await transaction.rollback();
          return { error: 'Store not found', status: 404 };
        }
        const existingManagers = store.managerDetails || [];
        const merged = [...existingManagers];
        for (const newMgr of resolvedManagers) {
          if (!merged.some(em => em.managerEmail === newMgr.managerEmail)) {
            merged.push(newMgr);
          }
        }
        await Store.update({ managerDetails: merged }, { where: { id: storeId, brandId }, transaction });
        await transaction.commit();
        const updatedStore = await Store.findByPk(storeId);
        return { data: updatedStore };
      }

      await transaction.rollback();
      return { error: 'Invalid parameters. Pass storeId, storeIds, or assignments.', status: 400 };
    } catch (error) {
      await transaction.rollback();
      if (error.error && error.status) {
        return error;
      }
      throw error;
    }
  }

  static async updateManager(payload, user) {
    const { managerId, managerName, managerEmail, storeId, storeIds, assignments } = payload;
    const brandId = user?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required', status: 400 };
    }

    if (storeId || storeIds || assignments) {
      return await this.assignManager(payload, user);
    }

    if (!managerId) {
      return { error: 'managerId is required to update manager profile details', status: 400 };
    }

    const transaction = await sequelize.transaction();
    try {
      const stores = await Store.findAll({
        where: {
          brandId,
          managerDetails: {
            [Op.contains]: [{ managerId: managerId }]
          }
        },
        transaction
      });

      for (const store of stores) {
        const updatedList = (store.managerDetails || []).map(mgr => {
          if (mgr.managerId === managerId) {
            return {
              ...mgr,
              ...(managerName && { managerName }),
              ...(managerEmail && { managerEmail }),
            };
          }
          return mgr;
        });
        await Store.update(
          { managerDetails: updatedList },
          { where: { id: store.id, brandId }, transaction }
        );
      }

      await transaction.commit();
      return { data: { success: true, updatedStoresCount: stores.length } };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  static async deleteManager(payload, user) {
    const { storeId, storeIds, managerEmail, managerEmails } = payload;
    const brandId = user?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required', status: 400 };
    }

    const emailsToRemove = Array.isArray(managerEmails)
      ? managerEmails
      : (managerEmail ? [managerEmail] : []);

    if (emailsToRemove.length === 0) {
      const transaction = await sequelize.transaction();
      try {
        const storesToUpdate = [];
        if (Array.isArray(storeIds) && storeIds.length > 0) {
          const found = await Store.findAll({ where: { id: { [Op.in]: storeIds }, brandId }, transaction });
          storesToUpdate.push(...found);
        } else if (storeId) {
          const found = await Store.findOne({ where: { id: storeId, brandId }, transaction });
          if (found) storesToUpdate.push(found);
        }

        if (storesToUpdate.length === 0) {
          await transaction.rollback();
          return { error: 'Store not found', status: 404 };
        }

        for (const store of storesToUpdate) {
          await Store.update(
            { managerDetails: [] },
            { where: { id: store.id, brandId }, transaction }
          );
        }

        await transaction.commit();
        return { data: { success: true } };
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    }

    const transaction = await sequelize.transaction();
    try {
      const storesToUpdate = [];
      if (Array.isArray(storeIds) && storeIds.length > 0) {
        const found = await Store.findAll({ where: { id: { [Op.in]: storeIds }, brandId }, transaction });
        storesToUpdate.push(...found);
      } else if (storeId) {
        const found = await Store.findOne({ where: { id: storeId, brandId }, transaction });
        if (found) storesToUpdate.push(found);
      }

      if (storesToUpdate.length === 0) {
        await transaction.rollback();
        return { error: 'Store not found', status: 404 };
      }

      for (const store of storesToUpdate) {
        const filteredManagers = (store.managerDetails || []).filter(
          mgr => !emailsToRemove.includes(mgr.managerEmail)
        );
        await Store.update(
          { managerDetails: filteredManagers },
          { where: { id: store.id, brandId }, transaction }
        );
      }

      await transaction.commit();
      return { data: { success: true } };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  static async getManagerDetails(storeId, user) {
    const brandId = user?.brandId;
    const store = await Store.findOne({ where: { id: storeId, brandId } });
    if (!store) {
      return { error: 'Store not found', status: 404 };
    }
    return { data: store.managerDetails || [] };
  }

  static async listManagers(user, storeId) {
    const brandId = user?.brandId;
    const allAdmins = await User.findAll({
      where: { brandId, userType: 'admin', isActive: true }, // 👈 brandId yahi scope kar raha hai ki sirf isi super_admin ke admins aayein
      attributes: ['id', 'name', 'email', 'createdBy', 'createdAt'],
    });

    // ✅ Step 2: Assigned managers (specific store ke liye, ya saari stores ke)
    const whereClause = { brandId };
    if (storeId) {
      whereClause.id = storeId;
    }

    const stores = await Store.findAll({ where: whereClause });

    const assignedManagerIds = new Set();
    const managersList = [];

    for (const store of stores) {
      if (Array.isArray(store.managerDetails)) {
        for (const mgr of store.managerDetails) {
          assignedManagerIds.add(mgr.managerId || mgr.id);
          managersList.push({
            storeId: store.id,
            storeName: store.storeDetails?.name,
            assigned: true,
            ...mgr,
          });
        }
      }
    }

    // ✅ Step 3: Jo is brand ke admins assign nahi hue, unhe "available" status ke saath daalo
    const availableAdmins = allAdmins
      .filter((admin) => !assignedManagerIds.has(admin.id))
      .map((admin) => ({
        managerId: admin.id,
        name: admin.name,
        email: admin.email,
        assigned: false,
        storeId: null,
        storeName: null,
      }));

    return { data: [...managersList, ...availableAdmins] };
  }

  static async getStoreAssignments(storeId, user) {
    const brandId = user?.brandId;

    const store = await Store.findOne({
      where: { id: storeId, brandId },
      attributes: ['id', 'storeCode', 'storeDetails', 'managerDetails', 'staffDetails'],
    });

    if (!store) {
      return { error: 'Store not found', status: 404 };
    }

    return {
      data: {
        storeId: store.id,
        storeCode: store.storeCode,
        storeName: store.storeDetails?.name || null,
        managers: Array.isArray(store.managerDetails) ? store.managerDetails : [],
        staff: Array.isArray(store.staffDetails) ? store.staffDetails : [],
      },
    };
  }

  // ── Staff Management ────────────────────────────

  static async assignStaff(payload, user) {
    const { storeId, storeIds, staffEmails, assignments } = payload;
    const brandId = user?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required', status: 400 };
    }

    const transaction = await sequelize.transaction();
    try {
      // ✅ FIX — email ko normalize karo (trim + lowercase), brandId se bhi
      // scope karo (dusre brand ka user galti se match na ho), aur jo email
      // match na ho unhe explicitly "notFound" me wapas bhejo — pehle
      // ye silently ignore ho jaata tha aur phir bhi "success" bol deta tha.
      const resolveStaffList = async (emails) => {
        if (!Array.isArray(emails) || emails.length === 0) return { resolved: [], notFound: [] };
        const resolved = [];
        const notFound = [];
        for (const rawEmail of emails) {
          const email = String(rawEmail).trim().toLowerCase();
          const userDetails = await User.findOne({ where: { email, brandId }, transaction });
          if (userDetails) {
            resolved.push({
              userId: userDetails.id,
              userName: userDetails.name,
              userEmail: userDetails.email,
              userType: userDetails.userType, // ✅ frontend badge ke liye
            });
          } else {
            notFound.push(rawEmail);
          }
        }
        return { resolved, notFound };
      };

      if (Array.isArray(assignments) && assignments.length > 0) {
        const allNotFound = [];
        for (const assign of assignments) {
          const { resolved, notFound } = await resolveStaffList(assign.staffEmails);
          allNotFound.push(...notFound);

          const store = await Store.findOne({ where: { id: assign.storeId, brandId }, transaction });
          if (!store) {
            await transaction.rollback();
            return { error: `Store with ID ${assign.storeId} not found`, status: 404 };
          }

          const existingStaff = store.staffDetails || [];
          const merged = [...existingStaff];
          for (const newStaff of resolved) {
            if (!merged.some(es => es.userEmail === newStaff.userEmail)) {
              merged.push(newStaff);
            }
          }

          await Store.update(
            { staffDetails: merged },
            { where: { id: assign.storeId, brandId }, transaction }
          );
        }
        await transaction.commit();
        return {
          data: {
            success: true,
            message: allNotFound.length
              ? `Staff assigned, lekin ye email nahi mile: ${allNotFound.join(', ')}`
              : 'Staff assigned successfully',
          },
        };
      }

      if (Array.isArray(storeIds) && storeIds.length > 0) {
        const { resolved, notFound } = await resolveStaffList(staffEmails);
        if (resolved.length === 0) {
          await transaction.rollback();
          return { error: `No matching valid staff emails found: ${notFound.join(', ')}`, status: 400 };
        }

        const stores = await Store.findAll({ where: { id: { [Op.in]: storeIds }, brandId }, transaction });
        if (stores.length === 0) {
          await transaction.rollback();
          return { error: 'No stores found for this brand', status: 404 };
        }

        for (const store of stores) {
          const existingStaff = store.staffDetails || [];
          const merged = [...existingStaff];
          for (const newStaff of resolved) {
            if (!merged.some(es => es.userEmail === newStaff.userEmail)) {
              merged.push(newStaff);
            }
          }
          await Store.update(
            { staffDetails: merged },
            { where: { id: store.id, brandId }, transaction }
          );
        }
        await transaction.commit();
        return { data: { success: true, notFound: notFound.length ? notFound : undefined } };
      }

      if (storeId) {
        const { resolved, notFound } = await resolveStaffList(staffEmails);
        if (resolved.length === 0) {
          await transaction.rollback();
          return { error: `No matching valid staff emails found: ${notFound.join(', ')}`, status: 400 };
        }

        const store = await Store.findOne({ where: { id: storeId, brandId }, transaction });

        // ✅ DEBUG — store mila to uske actual column values print karo
        console.log('DEBUG → store.findOne result:', store ? { id: store.id, brandId: store.brandId, storeIdType: typeof storeId, brandIdType: typeof brandId } : 'NULL — store nahi mila');

        if (!store) {
          await transaction.rollback();
          return { error: `Store not found (storeId=${storeId}, brandId=${brandId})`, status: 404 };
        }

        const existingStaff = store.staffDetails || [];
        const merged = [...existingStaff];
        for (const newStaff of resolved) {
          if (!merged.some(es => es.userEmail === newStaff.userEmail)) {
            merged.push(newStaff);
          }
        }

        // ✅ DEBUG — Sequelize ki actual SQL dekho (logging: console.log force karo)
        const [affectedCount] = await Store.update(
          { staffDetails: merged },
          {
            where: { id: storeId, brandId },
            transaction,
            logging: (sql) => console.log('DEBUG → RAW SQL:', sql), // ✅ ye line important hai
          }
        );

        console.log('DEBUG → affectedCount:', affectedCount);

        if (affectedCount === 0) {
          await transaction.rollback();
          return {
            error: `Failed to update store — no matching record found (storeId=${storeId}, brandId=${brandId}).`,
            status: 409,
          };
        }

        await transaction.commit();
        const updatedStore = await Store.findByPk(storeId);
        return { data: updatedStore, notFound: notFound.length ? notFound : undefined };
      }

      await transaction.rollback();
      return { error: 'Invalid parameters. Pass storeId, storeIds, or assignments.', status: 400 };
    } catch (error) {
      await transaction.rollback();
      if (error.error && error.status) {
        return error;
      }
      throw error;
    }
  }

  static async updateStaff(payload, user) {
    const { storeId, storeIds, staffEmails, assignments } = payload;
    const brandId = user?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required', status: 400 };
    }

    const transaction = await sequelize.transaction();
    try {
      const resolveStaffList = async (emails) => {
        if (!Array.isArray(emails)) return [];
        const resolved = [];
        for (const email of emails) {
          const userDetails = await User.findOne({ where: { email }, transaction });
          if (userDetails) {
            if (userDetails.userType !== 'staff') {
              throw { error: `User with email ${email} is not of user type staff`, status: 400 };
            }
            resolved.push({
              userId: userDetails.id,
              userName: userDetails.name,
              userEmail: userDetails.email,
            });
          }
        }
        return resolved;
      };

      if (Array.isArray(assignments) && assignments.length > 0) {
        for (const assign of assignments) {
          const resolvedStaff = await resolveStaffList(assign.staffEmails);
          await Store.update(
            { staffDetails: resolvedStaff },
            { where: { id: assign.storeId, brandId }, transaction }
          );
        }
        await transaction.commit();
        return { data: { success: true } };
      }

      if (Array.isArray(storeIds) && storeIds.length > 0) {
        const resolvedStaff = await resolveStaffList(staffEmails);
        await Store.update(
          { staffDetails: resolvedStaff },
          { where: { id: { [Op.in]: storeIds }, brandId }, transaction }
        );
        await transaction.commit();
        return { data: { success: true } };
      }

      if (storeId) {
        const resolvedStaff = await resolveStaffList(staffEmails);
        await Store.update(
          { staffDetails: resolvedStaff },
          { where: { id: storeId, brandId }, transaction }
        );
        await transaction.commit();
        const updatedStore = await Store.findByPk(storeId);
        return { data: updatedStore };
      }

      await transaction.rollback();
      return { error: 'Invalid parameters. Pass storeId, storeIds, or assignments.', status: 400 };
    } catch (error) {
      await transaction.rollback();
      if (error.error && error.status) {
        return error;
      }
      throw error;
    }
  }

  static async deleteStaff(payload, user) {
    const { storeId, storeIds, staffEmail, staffEmails } = payload;
    const brandId = user?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required', status: 400 };
    }

    const emailsToRemove = Array.isArray(staffEmails)
      ? staffEmails
      : (staffEmail ? [staffEmail] : []);

    if (emailsToRemove.length === 0) {
      return { error: 'staffEmail or staffEmails parameter is required', status: 400 };
    }

    const transaction = await sequelize.transaction();
    try {
      const storesToUpdate = [];
      if (Array.isArray(storeIds) && storeIds.length > 0) {
        const found = await Store.findAll({ where: { id: { [Op.in]: storeIds }, brandId }, transaction });
        storesToUpdate.push(...found);
      } else if (storeId) {
        const found = await Store.findOne({ where: { id: storeId, brandId }, transaction });
        if (found) storesToUpdate.push(found);
      }

      if (storesToUpdate.length === 0) {
        await transaction.rollback();
        return { error: 'Store not found', status: 404 };
      }

      for (const store of storesToUpdate) {
        const filteredStaff = (store.staffDetails || []).filter(
          staff => !emailsToRemove.includes(staff.userEmail)
        );
        await Store.update(
          { staffDetails: filteredStaff },
          { where: { id: store.id, brandId }, transaction }
        );
      }

      await transaction.commit();
      return { data: { success: true } };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  static async getStaffDetails(storeId, user) {
    const brandId = user?.brandId;
    const store = await Store.findOne({ where: { id: storeId, brandId } });
    if (!store) {
      return { error: 'Store not found', status: 404 };
    }
    return { data: store.staffDetails || [] };
  }

  static async listStaff(user, storeId) {
    const brandId = user?.brandId;

    // ✅ Step 1: Is brand ke saare staff users (jo super_admin/admin ne create kiye hain)
    const allStaff = await User.findAll({
      where: { brandId, userType: 'staff', isActive: true },
      attributes: ['id', 'name', 'email', 'createdBy', 'createdAt'],
    });

    // ✅ Step 2: Assigned staff (specific store ke liye, ya saari stores ke)
    const whereClause = { brandId };
    if (storeId) {
      whereClause.id = storeId;
    }

    const stores = await Store.findAll({ where: whereClause });

    const assignedStaffIds = new Set();
    const staffList = [];

    for (const store of stores) {
      if (Array.isArray(store.staffDetails)) {
        for (const staff of store.staffDetails) {
          assignedStaffIds.add(staff.userId || staff.id);
          staffList.push({
            storeId: store.id,
            storeName: store.storeDetails?.name,
            assigned: true,
            ...staff,
          });
        }
      }
    }

    // ✅ Step 3: Jo is brand ke staff assign nahi hue, unhe "available" status ke saath daalo
    const availableStaff = allStaff
      .filter((staff) => !assignedStaffIds.has(staff.id))
      .map((staff) => ({
        userId: staff.id,
        userName: staff.name,
        userEmail: staff.email,
        assigned: false,
        storeId: null,
        storeName: null,
      }));

    return { data: [...staffList, ...availableStaff] };
  }

  static async assignUserToStore(payload, currentUser) {
    const { storeId, userId, email, userType, users } = payload;
    const brandId = currentUser?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required', status: 400 };
    }

    if (!storeId) {
      return { error: 'storeId is required', status: 400 };
    }

    // 1. Verify Store exists and belongs to the brand
    const store = await Store.findOne({ where: { id: storeId, brandId } });
    if (!store) {
      return { error: 'Store not found', status: 404 };
    }

    // 2. Normalize inputs to an array of assignments
    const normalizedAssignments = [];
    if (Array.isArray(users)) {
      for (const u of users) {
        normalizedAssignments.push({
          userId: u.userId,
          email: u.email,
          userType: u.userType
        });
      }
    } else if (Array.isArray(userId)) {
      for (const id of userId) {
        normalizedAssignments.push({
          userId: id,
          email: null,
          userType: userType
        });
      }
    } else if (Array.isArray(email)) {
      for (const mail of email) {
        normalizedAssignments.push({
          userId: null,
          email: mail,
          userType: userType
        });
      }
    } else {
      normalizedAssignments.push({
        userId,
        email,
        userType
      });
    }

    const transaction = await sequelize.transaction();
    try {
      const results = [];

      for (const assign of normalizedAssignments) {
        const uId = assign.userId;
        const uEmail = assign.email;
        const uType = assign.userType;

        if (!uId && !uEmail) {
          throw { error: 'userId or email is required for all assignments', status: 400 };
        }

        let userToAssign;
        if (uId) {
          userToAssign = await User.findOne({ where: { id: uId }, transaction });
        } else if (uEmail) {
          userToAssign = await User.findOne({ where: { email: uEmail.trim().toLowerCase() }, transaction });
        }

        if (!userToAssign) {
          throw { error: `User with ID/Email ${uId || uEmail} not found`, status: 404 };
        }

        // Validate brand matches
        if (store.brandId !== brandId || userToAssign.brandId !== brandId) {
          throw { error: `Brand ID mismatch for user ${userToAssign.email || userToAssign.id}. Must belong to brand ${brandId}`, status: 400 };
        }

        // Check if user is already assigned to any store
        const existingAssignment = await StoreUser.findOne({
          where: { userId: userToAssign.id },
          transaction
        });
        if (existingAssignment) {
          const assignedStore = await Store.findOne({
            where: { id: existingAssignment.storeId },
            transaction
          });
          const assignedStoreName = assignedStore?.storeDetails?.storeName || assignedStore?.storeCode || 'another store';
          throw {
            error: `User is already assigned to store '${assignedStoreName}'.`,
            status: 400
          };
        }

        // Resolve userType (fallback to user's DB type, or default to 'staff')
        const finalUserType = (uType || userToAssign.userType || 'staff').trim().toLowerCase();

        // // 🔒 VALIDATION: Only ONE Manager per store
        // if (finalUserType === 'manager') {
        //   const existingManager = await StoreUser.findOne({
        //     where: {
        //       storeId: store.id,
        //       userType: 'manager',
        //       userId: { [Op.ne]: userToAssign.id }  // Exclude current user if updating
        //     },
        //     transaction
        //   });
        //   if (existingManager) {
        //     throw {
        //       error: 'This store already has a Manager assigned. Only one Manager is allowed per store.',
        //       status: 400
        //     };
        //   }
        // }

        const [assignment, created] = await StoreUser.findOrCreate({
          where: { storeId: store.id, userId: userToAssign.id },
          defaults: {
            storeCode: store.storeCode,
            userName: userToAssign.name,
            userEmail: userToAssign.email,
            userType: finalUserType,
            brandId,
            parentId: store.parentId || currentUser.parentId || null,
            assignedBy: currentUser?.id || currentUser?.userId || null,
            assignedByEmail: currentUser?.email || null
          },
          transaction
        });

        if (!created) {
          await assignment.update({
            userName: userToAssign.name,
            userEmail: userToAssign.email,
            userType: finalUserType,
            assignedBy: currentUser?.id || currentUser?.userId || null,
            assignedByEmail: currentUser?.email || null
          }, { transaction });
        }

        results.push(assignment);
      }

      await transaction.commit();

      const wasBulkRequest = Array.isArray(users) || Array.isArray(userId) || Array.isArray(email);
      return { data: wasBulkRequest ? results : results[0] };
    } catch (err) {
      await transaction.rollback();
      if (err.error && err.status) {
        return err;
      }
      throw err;
    }
  }

  static async unassignUserFromStore(payload, currentUser) {
    const { storeId, userId, email } = payload;
    const brandId = currentUser?.brandId;

    if (!brandId) {
      return { error: 'Brand ID is required', status: 400 };
    }

    if (!storeId || (!userId && !email)) {
      return { error: 'storeId and (userId or email) are required', status: 400 };
    }

    const whereClause = { storeId, brandId };
    if (userId) {
      if (Array.isArray(userId)) {
        whereClause.userId = { [Op.in]: userId };
      } else {
        whereClause.userId = userId;
      }
    } else if (email) {
      if (Array.isArray(email)) {
        const normalizedEmails = email.map(e => e.trim().toLowerCase());
        whereClause.userEmail = { [Op.in]: normalizedEmails };
      } else {
        whereClause.userEmail = email.trim().toLowerCase();
      }
    }

    const deleted = await StoreUser.destroy({ where: whereClause, force: true });
    if (deleted === 0) {
      return { error: 'Assignment not found', status: 404 };
    }

    return {
      data: {
        success: true,
        unassignedCount: deleted,
        unassignedBy: currentUser?.id || currentUser?.userId || null,
        unassignedByEmail: currentUser?.email || null
      }
    };
  }
  // all user for store
  static async getStoreUsers(storeId, currentUser, query = {}) {
    const brandId = currentUser?.brandId;
    if (!brandId) {
      return { error: 'Brand ID is required', status: 400 };
    }

    let { page = 1, limit = 10 } = query;
    page = Number(page);
    limit = Number(limit);
    const offset = (page - 1) * limit;

    const store = await Store.findOne({ where: { id: storeId, brandId } });
    if (!store) {
      return { error: 'Store not found', status: 404 };
    }

    // Role-based access control
    const isSuperAdmin = currentUser?.userType === 'super_admin' || currentUser?.userType === 'ens';
    const isAdminRole = ['manager'].includes(currentUser?.userType);  // Only manager gets admin-level view
    const currentUserId = currentUser?.userId || currentUser?.id;

    let whereClause;
    if (isSuperAdmin) {
      // Super admin: see all store users
      whereClause = { storeId, brandId };
    } else if (isAdminRole) {
      // Admin roles: see all store users (but check if they have access to this store)
      const adminStoreAssignment = await StoreUser.findOne({ where: { userId: currentUserId, storeId, brandId } });
      if (!adminStoreAssignment) {
        return { error: 'Access denied to this store', status: 403 };
      }
      whereClause = { storeId, brandId };
    } else {
      // Regular staff: see only themselves
      whereClause = { userId: currentUserId, storeId, brandId };
    }

    // Count total records before pagination
    const count = await StoreUser.count({ where: whereClause });

    // Fetch paginated records
    const assignments = await StoreUser.findAll({
      where: whereClause,
      limit,
      offset,
      order: [['createdAt', 'DESC']]
    });

    if (!assignments.length && currentUser?.userType !== 'super_admin' && currentUser?.userType !== 'ens') {
      return { error: 'User not assigned to this store', status: 403 };
    }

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

    return {
      totalRecords: count,
      totalPages: Math.ceil(count / limit),
      currentPage: page,
      limit,
      data: results
    };
  }
}