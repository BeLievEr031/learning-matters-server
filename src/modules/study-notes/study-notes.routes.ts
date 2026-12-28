import { Router } from 'express';
import { studyNotesController } from './study-notes.controller.js';
import { validate } from '../../middleware/validate.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { handleSingleUpload } from '../../middleware/upload.js';
import {
  generateStudyNotesSchema,
  listStudyNotesQuerySchema,
  studyNoteIdParamSchema,
  updateStudyNoteSchema,
} from './study-notes.schemas.js';

/**
 * Router mounted at /api/v1/study-notes
 */
export const studyNotesRouter: Router = Router();

// Generate AI study notes (Gemini 2.5 Flash) from teacher material — teachers only
studyNotesRouter.post(
  '/',
  authenticate,
  authorize('teacher'),
  handleSingleUpload('file'),
  validate({ body: generateStudyNotesSchema }),
  studyNotesController.generateStudyNotes,
);

// List study notes (school-scoped; students see published only)
studyNotesRouter.get(
  '/',
  authenticate,
  authorize('super_admin', 'admin', 'principal', 'class_teacher', 'teacher', 'student'),
  validate({ query: listStudyNotesQuerySchema }),
  studyNotesController.listStudyNotes,
);

// Get a single study note
studyNotesRouter.get(
  '/:id',
  authenticate,
  authorize('super_admin', 'admin', 'principal', 'class_teacher', 'teacher', 'student'),
  validate({ params: studyNoteIdParamSchema }),
  studyNotesController.getStudyNoteById,
);

// Edit / publish a study note — authoring teacher, school admin, or super_admin
studyNotesRouter.patch(
  '/:id',
  authenticate,
  authorize('teacher', 'admin', 'super_admin'),
  validate({ params: studyNoteIdParamSchema, body: updateStudyNoteSchema }),
  studyNotesController.updateStudyNote,
);

// Soft-delete a study note — authoring teacher, school admin, or super_admin
studyNotesRouter.delete(
  '/:id',
  authenticate,
  authorize('teacher', 'admin', 'super_admin'),
  validate({ params: studyNoteIdParamSchema }),
  studyNotesController.deleteStudyNote,
);
