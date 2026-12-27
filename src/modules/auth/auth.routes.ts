import { Router } from 'express';
import { authController } from './auth.controller.js';
import { validate } from '../../middleware/validate.js';
import { authenticate, authenticateAllowingPasswordChange } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { createAuthRateLimiter } from '../../middleware/rate-limit.js';
import {
  changePasswordSchema,
  registerSchema,
  loginSchema,
  refreshSchema,
  logoutSchema,
} from './auth.schemas.js';

export const authRouter: Router = Router();

const authLimiter = createAuthRateLimiter();

// Create an account: super admins and school admins only (there is no public
// sign-up). The caller stays logged in as themselves; no tokens are issued.
// No authLimiter: it guards password guessing, and only admins reach this
// route (the global rate limit still applies).
authRouter.post(
  '/register',
  authenticate,
  authorize('super_admin', 'admin'),
  validate({ body: registerSchema }),
  authController.register,
);

authRouter.post('/login', authLimiter, validate({ body: loginSchema }), authController.login);

authRouter.post('/refresh', authLimiter, validate({ body: refreshSchema }), authController.refresh);

authRouter.post('/logout', validate({ body: logoutSchema }), authController.logout);

// Users still on a temporary password may log out, read "me" and change it;
// every other route answers 403 PASSWORD_CHANGE_REQUIRED until they do.
authRouter.post('/logout-all', authenticateAllowingPasswordChange, authController.logoutAll);

// GET /api/v1/auth/me — returns the current authenticated user's profile
authRouter.get('/me', authenticateAllowingPasswordChange, authController.me);

// Change your own password (checks the current one); rate-limited against guessing.
authRouter.post(
  '/change-password',
  authLimiter,
  authenticateAllowingPasswordChange,
  validate({ body: changePasswordSchema }),
  authController.changePassword,
);
