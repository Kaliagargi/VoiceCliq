import { Router } from "express";
import {
  forgotPassword,
  login,
  logout,
  refresh,
  register,
  resendCode,
  resetPassword,
  verify,
} from "../controllers/auth.controller";
import { authenticate } from "../middleware/authenticate";
import { createRateLimiter } from "../middleware/rateLimiter";
import { validateRequest } from "../middleware/validateRequest";
import {
  forgotPasswordSchema,
  loginSchema,
  refreshTokenSchema,
  registerSchema,
  resendCodeSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "../validators/auth.validator";

const router = Router();
const authLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30, keyPrefix: "auth" });

router.use(authLimiter);

router.post("/register", validateRequest({ body: registerSchema }), register);
router.post("/login", validateRequest({ body: loginSchema }), login);
router.post("/refresh", validateRequest({ body: refreshTokenSchema }), refresh);
router.post("/logout", authenticate, logout);
router.post("/verify-email", validateRequest({ body: verifyEmailSchema }), verify);
router.post("/resend-code", validateRequest({ body: resendCodeSchema }), resendCode);
router.post("/forgot-password", validateRequest({ body: forgotPasswordSchema }), forgotPassword);
router.post("/reset-password", validateRequest({ body: resetPasswordSchema }), resetPassword);

export default router;
