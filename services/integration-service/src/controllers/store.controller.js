import { StoreService } from '../services/store.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';
import { uploadToCloudinary } from '../config/cloudinary.js';
import { OlaMapsService } from '../../../../shared/services/olaMaps.service.js';

const preparePayload = async (req) => {
  const rawBody = req.body || {};
  const payload = {};

  // Clean up keys (trim tabs/spaces) and clean up string values (strip accidental surrounding quotes)
  Object.keys(rawBody).forEach(key => {
    const cleanKey = key.trim();
    let val = rawBody[key];
    if (typeof val === 'string') {
      val = val.trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1).trim();
      }
    }
    payload[cleanKey] = val;
  });

  // Parse JSON strings if payload sent via multipart/form-data
  ['storeAddress', 'storeDetails', 'managerEmails', 'staffDetails'].forEach(key => {
    if (payload[key] && typeof payload[key] === 'string') {
      try {
        payload[key] = JSON.parse(payload[key]);
      } catch (e) { }
    }
  });

  // Check for uploaded file
  const file = req.file || (req.files && (req.files.find(f => f.fieldname === 'storeBanner' || f.fieldname === 'banner' || f.fieldname === 'file') || req.files[0]));
  if (file) {
    try {
      const cloudRes = await uploadToCloudinary(file.buffer, 'stores');
      payload.storeBanner = cloudRes.secure_url || cloudRes.url;
    } catch (err) {
      console.error('[Cloudinary Upload Error]', err);
      payload.storeBanner = `https://res.cloudinary.com/demo/image/upload/v${Math.floor(Date.now() / 1000)}/${Date.now()}_${file.originalname || 'banner.jpg'}`;
    }
  }

  return payload;
};

export const createStore = async (req, res) => {
  try {
    const payload = await preparePayload(req);

    const userObj = {
      userId: req.user?.userId,
      brandId: req.user?.brandId || payload.brandId || payload.vendorObjId,
      parentId: req.user?.parentId,
      userType: req.user?.userType
    };

    // manager assignment constraint
    const hasManagerInput = payload.managerEmail || (Array.isArray(payload.managerEmails) && payload.managerEmails.length > 0);
    if (hasManagerInput && userObj.userType !== 'super_admin' && userObj.userType !== 'ens') {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, 'Only super_admin can assign managers to a store'));
    }

    const result = await StoreService.createStore(payload, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }

    return res.status(statusMaker.created)
      .json(successMessage(statusMaker.created, 'Store created successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const updateStore = async (req, res) => {
  try {
    const { storeId } = req.params;
    const rawPayload = await preparePayload(req);

    const userObj = {
      userId: req.user?.userId,
      brandId: req.user?.brandId || rawPayload.brandId || rawPayload.vendorObjId,
      parentId: req.user?.parentId,
      userType: req.user?.userType
    };

    // manager assignment constraint
    const hasManagerInput = rawPayload.managerEmail !== undefined || rawPayload.managerEmails !== undefined;
    if (hasManagerInput && userObj.userType !== 'super_admin' && userObj.userType !== 'ens') {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, 'Only super_admin can assign/update managers of a store'));
    }

    const payload = { ...rawPayload, id: storeId };
    const result = await StoreService.updateStore(payload, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Store updated successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getStoreById = async (req, res) => {
  try {
    const { storeId } = req.params;
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.query.brandId,
      parentId: req.user?.parentId,
      userId: req.user?.userId,
      userType: req.user?.userType,
      storeId: req.user?.storeId
    };

    const result = await StoreService.getStoreById(storeId, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.notFound)
        .json(successMessage(result.status || statusMaker.notFound, result.error));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Store fetched successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getStoresByBrandIdAll = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.body.vendorObjId,
      parentId: req.user?.parentId,
      userId: req.user?.userId,
      userType: req.user?.userType,
      storeId: req.user?.storeId
    };

    const payload = { ...req.query, ...req.body };
    const result = await StoreService.getStoresByBrandIdAll(userObj, payload);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Stores fetched successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getStoresByBrandId = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.body.vendorObjId,
      parentId: req.user?.parentId,
      userId: req.user?.userId,
      userType: req.user?.userType,
      storeId: req.user?.storeId
    };

    const payload = { ...req.query, ...req.body };
    const result = await StoreService.getStoresByBrandIdPaginated(payload, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Stores fetched successfully', {
        stores: result.data.stores,
        totalCount: result.data.pagination.totalItems,
        pagination: result.data.pagination
      }));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const deleteStore = async (req, res) => {
  try {
    const { storeId } = req.params;
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId,
      parentId: req.user?.parentId
    };

    const result = await StoreService.deleteStore(storeId, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.notFound)
        .json(successMessage(result.status || statusMaker.notFound, result.error));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Store deleted successfully.'));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const deleteStores = async (req, res) => {
  try {
    const { storeIds } = req.body;
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId,
      parentId: req.user?.parentId
    };

    const result = await StoreService.deleteStores(storeIds, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, `${result.data.deletedCount} store(s) deleted successfully.`));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

// Manager controllers
export const assignManager = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.body.vendorObjId || req.query.brandId,
      parentId: req.user?.parentId,
      userType: req.user?.userType
    };

    if (userObj.userType !== 'super_admin' && userObj.userType !== 'ens') {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, 'Only super_admin can assign managers'));
    }

    const result = await StoreService.assignManager(req.body, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Manager assigned successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const updateManager = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.body.vendorObjId || req.query.brandId,
      parentId: req.user?.parentId
    };
    const result = await StoreService.updateManager(req.body, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Manager details updated successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const deleteManager = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.body.vendorObjId || req.query.brandId,
      parentId: req.user?.parentId,
      userType: req.user?.userType
    };

    if (userObj.userType !== 'super_admin' && userObj.userType !== 'ens') {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, 'Only super_admin can unassign/delete managers'));
    }

    const result = await StoreService.deleteManager(req.body, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Manager deleted/unassigned successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getManagerDetails = async (req, res) => {
  try {
    const { storeId } = req.params;
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.query.brandId,
      parentId: req.user?.parentId
    };
    const result = await StoreService.getManagerDetails(storeId, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.notFound)
        .json(successMessage(result.status || statusMaker.notFound, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Manager details fetched successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const listManagers = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.query.brandId,
      parentId: req.user?.parentId
    };
    const storeId = req.query.storeId || req.body.storeId;
    const result = await StoreService.listManagers(userObj, storeId);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Managers fetched successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getStoreAssignments = async (req, res) => {
  try {
    const { storeId } = req.params;
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.query.brandId,
      parentId: req.user?.parentId,
    };
    const result = await StoreService.getStoreAssignments(storeId, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.notFound)
        .json(successMessage(result.status || statusMaker.notFound, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Store assignments fetched successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

// Staff controllers
export const assignStaff = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.body.vendorObjId || req.query.brandId,
      parentId: req.user?.parentId,
      userType: req.user?.userType
    };

    // ✅ DEBUG — ye line temporarily daal do, terminal me dekho kya aa raha hai
    console.log('DEBUG assignStaff → userObj:', userObj, '| body:', req.body);

    if (userObj.userType !== 'super_admin' && userObj.userType !== 'manager' && userObj.userType !== 'ens') {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, 'Only super_admin and manager can assign staff'));
    }

    const result = await StoreService.assignStaff(req.body, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Staff assigned successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const updateStaff = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.body.vendorObjId || req.query.brandId,
      parentId: req.user?.parentId,
      userType: req.user?.userType
    };

    if (userObj.userType !== 'super_admin' && userObj.userType !== 'manager' && userObj.userType !== 'ens') {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, 'Only super_admin and manager can update staff'));
    }

    const result = await StoreService.updateStaff(req.body, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Staff updated successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const deleteStaff = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.body.vendorObjId || req.query.brandId,
      parentId: req.user?.parentId,
      userType: req.user?.userType
    };

    if (userObj.userType !== 'super_admin' && userObj.userType !== 'manager' && userObj.userType !== 'ens') {
      return res.status(statusMaker.forbidden)
        .json(successMessage(statusMaker.forbidden, 'Only super_admin and manager can unassign/delete staff'));
    }

    const result = await StoreService.deleteStaff(req.body, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(successMessage.success, 'Staff deleted/unassigned successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getStaffDetails = async (req, res) => {
  try {
    const { storeId } = req.params;
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.query.brandId,
      parentId: req.user?.parentId
    };
    const result = await StoreService.getStaffDetails(storeId, userObj);
    if (result.error) {
      return res.status(result.status || statusMaker.notFound)
        .json(successMessage(result.status || statusMaker.notFound, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Staff details fetched successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const listStaff = async (req, res) => {
  try {
    const userObj = {
      brandId: req.user?.brandId || req.body.brandId || req.query.brandId,
      parentId: req.user?.parentId
    };
    const storeId = req.query.storeId || req.body.storeId;
    const result = await StoreService.listStaff(userObj, storeId);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Staff list fetched successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const assignUserToStore = async (req, res) => {
  try {
    const payload = req.body || {};
    const result = await StoreService.assignUserToStore(payload, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'User assigned to store successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const unassignUserFromStore = async (req, res) => {
  try {
    const payload = req.body || {};
    const result = await StoreService.unassignUserFromStore(payload, req.user);
    if (result.error) {
      return res.status(result.status || statusMaker.badRequest)
        .json(successMessage(result.status || statusMaker.badRequest, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'User unassigned from store successfully', result.data));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

export const getStoreUsers = async (req, res) => {
  try {
    const { storeId } = req.params;
    const result = await StoreService.getStoreUsers(storeId, req.user, req.query);
    if (result.error) {
      return res.status(result.status || statusMaker.notFound)
        .json(successMessage(result.status || statusMaker.notFound, result.error));
    }
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, 'Store users fetched successfully', result));
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

// ── LOCATION UTILITIES FOR FRONTEND (OLA Maps) ──────────────────────────────

const sendLocationResult = (res, result, successMsg) => {
  if (result.error) {
    const code = result.status || statusMaker.badRequest;
    return res.status(code).json(successMessage(code, result.error));
  }
  return res.status(statusMaker.success).json(successMessage(statusMaker.success, successMsg, result.data));
};

// GET /location/autocomplete?input=ens enterprises[&lat=28.61&lng=77.37]
export const getAutocompleteSuggestions = async (req, res) => {
  try {
    const input = req.query.input || req.query.query || req.query.q;
    const result = await OlaMapsService.placesAutocomplete(input, {
      latitude: req.query.latitude ?? req.query.lat,
      longitude: req.query.longitude ?? req.query.lng,
    });
    return sendLocationResult(res, result, 'Autocomplete suggestions fetched successfully');
  } catch (error) {
    // console.log(error)
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

// GET /location/geocode?address=Sector 63, Noida
export const geocodeLocation = async (req, res) => {
  try {
    const address = req.query.address || req.query.q;
    const result = await OlaMapsService.geocodeAddress(address);
    if (result.data) delete result.data.raw;
    return sendLocationResult(res, result, 'Geocoding resolved successfully');
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};

// GET /location/reverse-geocode?lat=28.6181&lng=77.3766
export const reverseGeocodeLocation = async (req, res) => {
  try {
    const latitude = req.query.latitude ?? req.query.lat;
    const longitude = req.query.longitude ?? req.query.lng;
    const result = await OlaMapsService.reverseGeocode(latitude, longitude);
    if (result.data) delete result.data.raw;
    return sendLocationResult(res, result, 'Reverse geocoding resolved successfully');
  } catch (error) {
    return res.status(statusMaker.internalError).json(errorMessage(statusMaker.internalError, error));
  }
};
