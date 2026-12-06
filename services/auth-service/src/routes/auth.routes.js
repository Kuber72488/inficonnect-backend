import { Router } from 'express';
import {
  login,
  register,
  logout,
  refreshToken,
  generateSsoToken,
  consumeSsoToken,
  changePassword,
  forgotPassword,
  verifyOtp,
  resetPassword,
  getProfile,
  updateProfile,
} from '../controllers/auth.controller.js';
import { authenticate, authorize, requirePermissionForUserType } from '../../../../shared/middlewares/authenticate.js';

const router = Router();

router.post('/login', login);
router.post('/logout', logout);
router.post('/refresh', refreshToken);

// ── User Profile (Authenticated Logged-in User) ───────────────────────────
router.get('/getProfile', authenticate, getProfile);
router.put('/updateProfile', authenticate, updateProfile);

// ── Change Password (Authenticated Logged-in User) ──────────────────────
router.post('/change-password', authenticate, changePassword);

// ── Forgot Password (Public 3-Step Flow) ─────────────────────────────────
// Step 1: Send OTP to Email
router.post('/forgot-password', forgotPassword);

// Step 2: Verify OTP
router.post('/verify-otp', verifyOtp);

// Step 3: Reset to New Password
router.post('/reset-password', resetPassword);


// ── SSO: Admin/Brand-Listing Portal (Website 1) → Brand Dashboard (Website 2) ──
// Generate: sirf ENS-level admin (Website 1 pe already logged-in) kar sakta hai.
router.post('/sso/generate', authenticate, authorize('ens'), generateSsoToken);
// Consume: public hai — token khud hi ek-baar-chalne-wala credential hai,
// isliye login se pehle isko authenticate se gate nahi kar sakte.
router.post('/sso/consume', consumeSsoToken);

router.post('/register/super-admin', authenticate, authorize('ens'), register);

router.post('/register', authenticate, requirePermissionForUserType('canWrite'), register);

// Backward-compatible aliases — purana frontend code chalta rahe (same
// generic dynamic permission check use karte hai, hardcoded nahi)
router.post('/register/admin', authenticate, requirePermissionForUserType('canWrite'), register);
router.post('/register/staff', authenticate, requirePermissionForUserType('canWrite'), register);

// ENS self-register (production mein env flag se band karo)
router.post('/register/ens', register);

export default router;
// import { Router } from 'express';
// import { login, register, logout, refreshToken } from '../controllers/auth.controller.js';
// import { authenticate, authorize } from '../../../../shared/middlewares/authenticate.js';

// const router = Router();

// router.post('/login', login);
// router.post('/logout', logout);
// router.post('/refresh', refreshToken);

// // ENS onboards super_admin (brand)
// router.post('/register/super-admin', authenticate, authorize('ens'), register);
// // super_admin onboards admin
// router.post('/register/admin', authenticate, authorize('super_admin'), register);
// // admin onboards staff
// router.post('/register/staff', authenticate, authorize('admin'), register);
// // ENS self-register (production mein env flag se band karo)
// router.post('/register/ens', register);

// export default router;