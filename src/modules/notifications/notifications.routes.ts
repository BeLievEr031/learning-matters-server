import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { notificationsController } from './notifications.controller.js';
import {
  registerDeviceSchema,
  removeDeviceSchema,
  tzQuerySchema,
} from './notifications.schemas.js';

/**
 * Router mounted at /api/v1/students/me: push devices, the inbox and progress.
 */
export const studentNotificationsRouter: Router = Router();

// Register this phone for push notifications (Expo push token)
studentNotificationsRouter.post(
  '/devices',
  authenticate,
  authorize('student'),
  validate({ body: registerDeviceSchema }),
  notificationsController.registerDevice,
);

// Stop push to this phone (called on logout)
studentNotificationsRouter.delete(
  '/devices',
  authenticate,
  authorize('student'),
  validate({ body: removeDeviceSchema }),
  notificationsController.removeDevice,
);

// Inbox: new lessons and quizzes waiting
studentNotificationsRouter.get(
  '/notifications',
  authenticate,
  authorize('student'),
  notificationsController.inbox,
);

// Progress tab: streak, totals, subjects, quiz trend, recent activity, badges
studentNotificationsRouter.get(
  '/progress',
  authenticate,
  authorize('student'),
  validate({ query: tzQuerySchema }),
  notificationsController.getProgress,
);
