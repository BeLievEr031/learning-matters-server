import { z } from 'zod';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'date is not a real day');

/** The student's UTC offset in minutes (India is 330). Days are counted in their time zone. */
const tz = z.coerce.number().int().min(-720).max(840).default(0);

/** Topic ids are readable codes like "phy-10-ch3-ohms-law"; uuids work too. */
const topicId = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'topicId may only use letters, numbers, "-" and "_"');

/** GET /students/me/lessons */
export const listLessonsQuerySchema = z.object({
  /** One day of the student's calendar. */
  date: isoDate.optional(),
  tz,
  subjectId: z.uuid('Invalid subject ID format').optional(),
  chapterId: z.uuid('Invalid chapter ID format').optional(),
  /** Cursor: the `taughtAt` of the last lesson already shown. */
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/** GET /students/me/lessons/calendar */
export const lessonCalendarQuerySchema = z.object({
  from: isoDate,
  days: z.coerce.number().int().min(1).max(62).default(7),
  tz,
});

export const lessonTopicParamSchema = z.object({ topicId });

/** POST /students/me/lessons/:topicId/read */
export const recordReadSchema = z.object({
  /** Furthest point reached in the notes, 0–100. */
  progress: z.coerce.number().int().min(0).max(100).default(0),
});

export type ListLessonsQuery = z.infer<typeof listLessonsQuerySchema>;
export type LessonCalendarQuery = z.infer<typeof lessonCalendarQuerySchema>;
export type RecordReadInput = z.infer<typeof recordReadSchema>;

// ─── Quiz ─────────────────────────────────────────────────────────────────────

const id = z.string().trim().min(1).max(100);

/** One answer. Only the fields for the question's type are sent. */
const quizResponseSchema = z.object({
  selected_option_id: id.optional(),
  selected_option_ids: z.array(id).max(20).optional(),
  answer: z.boolean().optional(),
  blanks: z.record(id, z.string().max(500)).optional(),
  pairs: z
    .array(z.object({ left_id: id, right_id: id }))
    .max(30)
    .optional(),
  ordered_ids: z.array(id).max(30).optional(),
  mapping: z
    .array(z.object({ item_id: id, category_id: id }))
    .max(50)
    .optional(),
  value: z.union([z.number(), z.string().max(50)]).optional(),
  /** Open answer for self-check questions (kept, not marked). */
  text: z.string().max(5000).optional(),
});

/** POST /students/me/lessons/:topicId/quiz/attempts */
export const submitQuizSchema = z.object({
  /** Made by the app; resending the same id returns the same attempt. */
  clientAttemptId: z.uuid('clientAttemptId must be a UUID'),
  answers: z
    .record(id, quizResponseSchema)
    .refine((a) => Object.keys(a).length <= 200, 'Too many answers'),
  startedAt: z.iso.datetime({ offset: true }).optional(),
  durationSec: z.coerce
    .number()
    .int()
    .min(0)
    .max(24 * 60 * 60)
    .optional(),
});

/** GET /students/me/quiz-attempts */
export const listAttemptsQuerySchema = z.object({
  topicId: topicId.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const attemptIdParamSchema = z.object({ attemptId: z.uuid('Invalid attempt ID format') });

export type SubmitQuizInput = z.infer<typeof submitQuizSchema>;
export type ListAttemptsQuery = z.infer<typeof listAttemptsQuerySchema>;
