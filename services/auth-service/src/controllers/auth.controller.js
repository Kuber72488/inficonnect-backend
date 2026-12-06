import { AuthService } from '../services/auth.service.js';
import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
import { apimessages } from '../../../../shared/helpers/message.js';

export const register = async (req, res) => {
  try {
    const { name, email, phone, password, userType } = req.body;
    let { brandId, parentId, roleId } = req.body;

    // ✅ Field-level required validation with specific error messages
    if (!name || !name.trim())
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Name is required.'));

    if (!email || !email.trim())
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Email is required.'));

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim()))
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Please provide a valid email address.'));

    if (!phone || !phone.trim())
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Phone number is required.'));

    // ✅ Basic phone validation — 10 digit number, optional leading +country code
    const phoneRegex = /^\+?[0-9]{10,15}$/;
    if (!phoneRegex.test(phone.trim())) {
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Please provide a valid phone number.'));
    }

    if (!password)
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Password is required.'));

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]).{8,}$/;
    if (!passwordRegex.test(password)) {
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, one number, and one special character.'));
    }

    if (!userType || !userType.trim())
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, 'userType is required.'));
    if (req.user && userType !== 'ens' && userType !== 'super_admin') {
      brandId = req.user.brandId;
      parentId = req.user.userId;
    }

    const result = await AuthService.register({
      name, email, phone, password, userType,
      brandId, parentId, roleId,
      createdBy: req.user?.userId || null,
    });
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.created)
      .json(successMessage(statusMaker.created, apimessages.created, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

export const login = async (req, res) => {
  try {
    const { email, password, portal } = req.body;
    if (!email || !password)
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));

    const result = await AuthService.login({ email, password, portal });
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

export const logout = async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    // ✅ userId pass karo taaki permissions cache bhi clear ho
    const userId = req.user?.userId;
    await AuthService.logout(token, userId);
    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.deleted));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

export const refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken)
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));

    const result = await AuthService.refreshToken(refreshToken);
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

// ── SSO: Admin/Brand-Listing Portal → Brand Dashboard ──────────────────

// Website 1 se call hota hai (logged-in ENS admin) — target brand ke liye
// short-lived one-time token maangta hai.
export const generateSsoToken = async (req, res) => {
  try {
    const { brandId, email } = req.body;
    if (!brandId && !email)
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));

    const result = await AuthService.generateSsoToken({ brandId, email });
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

// Website 2 (yahi Brand Dashboard) — redirect ke baad frontend isse call
// karke token ko real login session (accessToken/refreshToken) se badalta hai.
export const consumeSsoToken = async (req, res) => {
  try {
    const { token } = req.body;
    if (!token)
      return res.status(statusMaker.badRequest)
        .json(successMessage(statusMaker.badRequest, apimessages.missing));

    const result = await AuthService.consumeSsoToken({ token });
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

// ── Password Management ───────────────────────────────────────────────

export const changePassword = async (req, res) => {
  try {
    const { oldPassword, newPassword, confirmPassword } = req.body;
    const userId = req.user?.userId || req.user?.id;

    if (!userId) {
      return res.status(statusMaker.unauthorized)
        .json(successMessage(statusMaker.unauthorized, apimessages.unauthorized));
    }

    const result = await AuthService.changePassword({ userId, oldPassword, newPassword, confirmPassword });
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, result.data.message));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const result = await AuthService.forgotPassword({ email });
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, result.data.message));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

export const verifyOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;
    const result = await AuthService.verifyOtp({ email, otp });
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, result.data.message));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

export const resetPassword = async (req, res) => {
  try {
    const { email, newPassword, confirmPassword } = req.body;
    const result = await AuthService.resetPassword({ email, newPassword, confirmPassword });
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, result.data.message));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

// GET PROFILE — Logged-in user ka profile data
export const getProfile = async (req, res) => {
  try {
    const userId = req.user?.userId;
    const result = await AuthService.getProfile(userId);
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.fetched, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

// UPDATE PROFILE — Logged-in user apna profile update kare
export const updateProfile = async (req, res) => {
  try {
    const userId = req.user?.userId;
    const result = await AuthService.updateProfile(userId, req.body);
    if (result.error) return res.status(result.status)
      .json(successMessage(result.status, result.error));

    return res.status(statusMaker.success)
      .json(successMessage(statusMaker.success, apimessages.updated, result.data));
  } catch (error) {
    return res.status(statusMaker.internalError)
      .json(errorMessage(statusMaker.internalError, error));
  }
};

// import { statusMaker } from '../../../../shared/helpers/statusMaker.js';
// import { successMessage, errorMessage } from '../../../../shared/helpers/response.js';
// import { apimessages } from '../../../../shared/helpers/message.js';

// export const register = async (req, res) => {
//   try {
//     const { name, email, password, userType, brandId, parentId, roleId } = req.body;
//     if (!name || !email || !password || !userType)
//       return res.status(statusMaker.badRequest)
//         .json(successMessage(statusMaker.badRequest, apimessages.missing));

//     const result = await AuthService.register({
//       name, email, password, userType,
//       brandId, parentId, roleId,
//       createdBy: req.user?.userId || null,
//     });
//     if (result.error) return res.status(result.status)
//       .json(successMessage(result.status, result.error));

//     return res.status(statusMaker.created)
//       .json(successMessage(statusMaker.created, apimessages.created, result.data));
//   } catch (error) {
//     return res.status(statusMaker.internalError)
//       .json(errorMessage(statusMaker.internalError, error));
//   }
// };

// export const login = async (req, res) => {
//   try {
//     const { email, password } = req.body;
//     if (!email || !password)
//       return res.status(statusMaker.badRequest)
//         .json(successMessage(statusMaker.badRequest, apimessages.missing));

//     const result = await AuthService.login({ email, password });
//     if (result.error) return res.status(result.status)
//       .json(successMessage(result.status, result.error));

//     return res.status(statusMaker.success)
//       .json(successMessage(statusMaker.success, apimessages.fetched, result.data));
//   } catch (error) {
//     return res.status(statusMaker.internalError)
//       .json(errorMessage(statusMaker.internalError, error));
//   }
// };

// export const logout = async (req, res) => {
//   try {
//     const token = req.headers.authorization?.split(' ')[1];
//     // ✅ userId pass karo taaki permissions cache bhi clear ho
//     const userId = req.user?.userId;
//     await AuthService.logout(token, userId);
//     return res.status(statusMaker.success)
//       .json(successMessage(statusMaker.success, apimessages.deleted));
//   } catch (error) {
//     return res.status(statusMaker.internalError)
//       .json(errorMessage(statusMaker.internalError, error));
//   }
// };

// export const refreshToken = async (req, res) => {
//   try {
//     const { refreshToken } = req.body;
//     if (!refreshToken)
//       return res.status(statusMaker.badRequest)
//         .json(successMessage(statusMaker.badRequest, apimessages.missing));

//     const result = await AuthService.refreshToken(refreshToken);
//     if (result.error) return res.status(result.status)
//       .json(successMessage(result.status, result.error));

//     return res.status(statusMaker.success)
//       .json(successMessage(statusMaker.success, apimessages.fetched, result.data));
//   } catch (error) {
//     return res.status(statusMaker.internalError)
//       .json(errorMessage(statusMaker.internalError, error));
//   }
// };