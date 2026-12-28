import express, { Router } from 'express';
import { taughtMaterialsController } from './taught-materials.controller.js';
import { validate } from '../../middleware/validate.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { authenticateUserOrService, requireServiceKey } from '../../middleware/service-auth.js';
import {
  createTaughtMaterialSchema,
  listTaughtMaterialsQuerySchema,
  saveTaughtContentSchema,
  TAUGHT_MATERIAL_BODY_LIMIT,
  topicIdParamSchema,
} from './taught-materials.schemas.js';

/** Teachers (and class teachers) of the school, plus super admins. */
const ROLES = ['super_admin', 'teacher', 'class_teacher'] as const;

/**
 * JSON parser with a larger limit for taught material, mounted in app.ts
 * before the global 100kb parser (which then skips the already-parsed body).
 */
export const taughtMaterialsBodyParser = express.json({ limit: TAUGHT_MATERIAL_BODY_LIMIT });

/**
 * Router mounted at /api/v1/taught-materials.
 */
export const taughtMaterialsRouter: Router = Router();

// Save what a teacher taught (topic of a chapter, for a grade and subject)
taughtMaterialsRouter.post(
  '/',
  authenticate,
  authorize(...ROLES),
  validate({ body: createTaughtMaterialSchema }),
  taughtMaterialsController.create,
);

// List materials (newest first, without the full text) for the teacher's
// school, optionally for one grade, subject or chapter
taughtMaterialsRouter.get(
  '/',
  authenticate,
  authorize(...ROLES),
  validate({ query: listTaughtMaterialsQuerySchema }),
  taughtMaterialsController.list,
);

// Get a taught material (with its notes and quiz) by topic id:
// teachers and super admins, or the AI service with its X-Service-Key
taughtMaterialsRouter.get(
  '/:topicId',
  authenticateUserOrService(...ROLES),
  validate({ params: topicIdParamSchema }),
  taughtMaterialsController.getByTopicId,
);

// Store the notes or quiz JSON generated for a topic: the AI service only
// (X-Service-Key header), never a logged-in user
taughtMaterialsRouter.post(
  '/:topicId/content',
  requireServiceKey,
  validate({ params: topicIdParamSchema, body: saveTaughtContentSchema }),
  taughtMaterialsController.saveContent,
);

// Soft-delete a taught material
taughtMaterialsRouter.delete(
  '/:topicId',
  authenticate,
  authorize(...ROLES),
  validate({ params: topicIdParamSchema }),
  taughtMaterialsController.remove,
);
