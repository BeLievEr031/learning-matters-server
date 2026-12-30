import { Router } from 'express';
import { studentsController } from './students.controller.js';
import { validate } from '../../middleware/validate.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import {
  studentLabAttemptsRouter,
  studentPracticalsRouter,
} from '../lab-practicals/lab-practicals.routes.js';
import { studentLessonsRouter, studentQuizAttemptsRouter } from '../lessons/lessons.routes.js';
import { studentNotificationsRouter } from '../notifications/notifications.routes.js';
import {
  createStudentSchema,
  updateStudentSchema,
  transferStudentSchema,
  listStudentsQuerySchema,
  studentIdParamSchema,
  gradeIdParamSchema,
} from './students.schemas.js';

/**
 * Sub-resource router mounted at /api/v1/grades/:gradeId/students
 */
export const gradeStudentsRouter: Router = Router({ mergeParams: true });

// Create student under grade (super_admin, own-school admin, or principal)
gradeStudentsRouter.post(
  '/',
  authenticate,
  authorize('super_admin', 'admin', 'principal'),
  validate({ params: gradeIdParamSchema, body: createStudentSchema }),
  studentsController.createStudent,
);

// List students in grade (super_admin, own-school admin, principal, class_teacher, or teacher)
gradeStudentsRouter.get(
  '/',
  authenticate,
  authorize('super_admin', 'admin', 'principal', 'class_teacher', 'teacher'),
  validate({ params: gradeIdParamSchema, query: listStudentsQuerySchema }),
  studentsController.listStudentsByGrade,
);

/**
 * Direct router mounted at /api/v1/students
 */
export const studentsRouter: Router = Router();

// Student self context routes (must precede /:studentId)
studentsRouter.get('/me', authenticate, authorize('student'), studentsController.getMe);
studentsRouter.use('/me/lab-practicals', studentPracticalsRouter);
studentsRouter.use('/me/lab-attempts', studentLabAttemptsRouter);
studentsRouter.use('/me/lessons', studentLessonsRouter);
studentsRouter.use('/me/quiz-attempts', studentQuizAttemptsRouter);
studentsRouter.use('/me', studentNotificationsRouter);
studentsRouter.get(
  '/me/subjects',
  authenticate,
  authorize('student'),
  studentsController.getMySubjects,
);

// Get student by ID (super_admin, school staff, or student themselves)
studentsRouter.get(
  '/:studentId',
  authenticate,
  authorize('super_admin', 'admin', 'principal', 'class_teacher', 'teacher', 'student'),
  validate({ params: studentIdParamSchema }),
  studentsController.getStudentById,
);

// Update student profile (super_admin, own-school admin, or principal)
studentsRouter.patch(
  '/:studentId',
  authenticate,
  authorize('super_admin', 'admin', 'principal'),
  validate({ params: studentIdParamSchema, body: updateStudentSchema }),
  studentsController.updateStudent,
);

// Transfer student to another grade (super_admin, own-school admin, or principal)
studentsRouter.patch(
  '/:studentId/transfer',
  authenticate,
  authorize('super_admin', 'admin', 'principal'),
  validate({ params: studentIdParamSchema, body: transferStudentSchema }),
  studentsController.transferStudent,
);

// Soft-delete student (super_admin, own-school admin, or principal)
studentsRouter.delete(
  '/:studentId',
  authenticate,
  authorize('super_admin', 'admin', 'principal'),
  validate({ params: studentIdParamSchema }),
  studentsController.deleteStudent,
);
