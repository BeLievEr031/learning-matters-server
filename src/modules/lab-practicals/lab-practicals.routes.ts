import { Router } from 'express';
import { labPracticalsController } from './lab-practicals.controller.js';
import { labAttemptsController } from './lab-attempts.controller.js';
import { listLabAttemptsQuerySchema, submitLabAttemptSchema } from './lab-attempts.schemas.js';
import { validate } from '../../middleware/validate.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import {
  createLabPracticalSchema,
  formOptionsQuerySchema,
  listLabPracticalsQuerySchema,
  listMyPracticalsQuerySchema,
  listSubjectPracticalsQuerySchema,
  practicalIdParamSchema,
  subjectIdParamSchema,
  updateLabPracticalSchema,
  validateLabPracticalSchema,
} from './lab-practicals.schemas.js';

const STAFF = ['super_admin', 'admin', 'principal', 'class_teacher', 'teacher'] as const;

/**
 * Router mounted at /api/v1/lab-practicals.
 * Uploading, editing and deleting practicals is reserved for super_admin.
 */
export const labPracticalsRouter: Router = Router();

// Check a practical JSON without saving it
labPracticalsRouter.post(
  '/validate',
  authenticate,
  authorize('super_admin'),
  validate({ body: validateLabPracticalSchema }),
  labPracticalsController.validate,
);

// Subjects of a school with the grades that teach them (for the upload form)
labPracticalsRouter.get(
  '/form-options',
  authenticate,
  authorize('super_admin'),
  validate({ query: formOptionsQuerySchema }),
  labPracticalsController.formOptions,
);

// Upload a practical for a school + subject, shared with one or more grades
labPracticalsRouter.post(
  '/',
  authenticate,
  authorize('super_admin'),
  validate({ body: createLabPracticalSchema }),
  labPracticalsController.create,
);

// List practicals (super_admin: any school; school staff: own school)
labPracticalsRouter.get(
  '/',
  authenticate,
  authorize(...STAFF),
  validate({ query: listLabPracticalsQuerySchema }),
  labPracticalsController.list,
);

// Get one practical with its JSON (staff of the practical's school)
labPracticalsRouter.get(
  '/:practicalId',
  authenticate,
  authorize(...STAFF),
  validate({ params: practicalIdParamSchema }),
  labPracticalsController.getById,
);

// Replace JSON, change subject/grades or status
labPracticalsRouter.patch(
  '/:practicalId',
  authenticate,
  authorize('super_admin'),
  validate({ params: practicalIdParamSchema, body: updateLabPracticalSchema }),
  labPracticalsController.update,
);

// Soft-delete a practical
labPracticalsRouter.delete(
  '/:practicalId',
  authenticate,
  authorize('super_admin'),
  validate({ params: practicalIdParamSchema }),
  labPracticalsController.remove,
);

/**
 * Router mounted at /api/v1/subjects/:subjectId/practicals:
 * every practical uploaded for a subject (staff of that school).
 */
export const subjectPracticalsRouter: Router = Router({ mergeParams: true });

subjectPracticalsRouter.get(
  '/',
  authenticate,
  authorize(...STAFF),
  validate({ params: subjectIdParamSchema, query: listSubjectPracticalsQuerySchema }),
  labPracticalsController.listBySubject,
);

/**
 * Router mounted at /api/v1/students/me/lab-practicals:
 * published practicals shared with the student's own grade.
 */
export const studentPracticalsRouter: Router = Router();

studentPracticalsRouter.get(
  '/',
  authenticate,
  authorize('student'),
  validate({ query: listMyPracticalsQuerySchema }),
  labPracticalsController.listMine,
);

studentPracticalsRouter.get(
  '/:practicalId',
  authenticate,
  authorize('student'),
  validate({ params: practicalIdParamSchema }),
  labPracticalsController.getMine,
);

// Record a finished (or abandoned) run of a practical shared with the student's grade.
studentPracticalsRouter.post(
  '/:practicalId/attempts',
  authenticate,
  authorize('student'),
  validate({ params: practicalIdParamSchema, body: submitLabAttemptSchema }),
  labAttemptsController.submit,
);

/**
 * Router mounted at /api/v1/students/me/lab-attempts: the student's lab runs.
 */
export const studentLabAttemptsRouter: Router = Router();

// Best score, attempts and completion per practical (for the Lab tab badges)
studentLabAttemptsRouter.get(
  '/best',
  authenticate,
  authorize('student'),
  labAttemptsController.best,
);

studentLabAttemptsRouter.get(
  '/',
  authenticate,
  authorize('student'),
  validate({ query: listLabAttemptsQuerySchema }),
  labAttemptsController.list,
);
