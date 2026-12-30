import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { lessonsController } from './lessons.controller.js';
import { quizController } from './quiz.controller.js';
import {
  attemptIdParamSchema,
  lessonCalendarQuerySchema,
  lessonTopicParamSchema,
  listAttemptsQuerySchema,
  listLessonsQuerySchema,
  recordReadSchema,
  submitQuizSchema,
} from './lessons.schemas.js';

/**
 * Router mounted at /api/v1/students/me/lessons: the lessons taught to the
 * student's own grade, with their AI notes. Students only.
 */
export const studentLessonsRouter: Router = Router();

studentLessonsRouter.get(
  '/',
  authenticate,
  authorize('student'),
  validate({ query: listLessonsQuerySchema }),
  lessonsController.list,
);

// Registered before /:topicId so "calendar" isn't read as a topic id.
studentLessonsRouter.get(
  '/calendar',
  authenticate,
  authorize('student'),
  validate({ query: lessonCalendarQuerySchema }),
  lessonsController.calendar,
);

studentLessonsRouter.get(
  '/:topicId',
  authenticate,
  authorize('student'),
  validate({ params: lessonTopicParamSchema }),
  lessonsController.get,
);

studentLessonsRouter.post(
  '/:topicId/read',
  authenticate,
  authorize('student'),
  validate({ params: lessonTopicParamSchema, body: recordReadSchema }),
  lessonsController.recordRead,
);

// The lesson's quiz, without answers
studentLessonsRouter.get(
  '/:topicId/quiz',
  authenticate,
  authorize('student'),
  validate({ params: lessonTopicParamSchema }),
  quizController.getQuiz,
);

// Submit answers; graded on the server. Resending the same clientAttemptId is safe.
studentLessonsRouter.post(
  '/:topicId/quiz/attempts',
  authenticate,
  authorize('student'),
  validate({ params: lessonTopicParamSchema, body: submitQuizSchema }),
  quizController.submit,
);

/**
 * Router mounted at /api/v1/students/me/quiz-attempts: the student's graded quizzes.
 */
export const studentQuizAttemptsRouter: Router = Router();

studentQuizAttemptsRouter.get(
  '/',
  authenticate,
  authorize('student'),
  validate({ query: listAttemptsQuerySchema }),
  quizController.listAttempts,
);

studentQuizAttemptsRouter.get(
  '/:attemptId',
  authenticate,
  authorize('student'),
  validate({ params: attemptIdParamSchema }),
  quizController.getAttempt,
);
