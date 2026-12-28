import { z } from 'zod';

/** Request body size allowed on /api/v1/taught-materials (the global limit is 100kb). */
export const TAUGHT_MATERIAL_BODY_LIMIT = '10mb';
/** Longest taught material accepted, in characters. */
export const MAX_TAUGHT_MATERIAL_LENGTH = 2_000_000;

/** Topic ids are readable codes like "phy-10-ch3-ohms-law"; uuids work too. */
const topicId = z
  .string()
  .trim()
  .min(1, 'topicId must not be empty')
  .max(100, 'topicId must be at most 100 characters')
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'topicId may only use letters, numbers, "-" and "_"');

/** Body for POST /api/v1/taught-materials. */
export const createTaughtMaterialSchema = z.object({
  /** Optional: generated (a uuid) when left out. */
  topicId: topicId.optional(),
  /** Required for super_admin; teachers default to (and must match) their own school. */
  schoolId: z.uuid('Invalid school ID format').optional(),
  gradeId: z.uuid('Invalid grade ID format'),
  subjectId: z.uuid('Invalid subject ID format'),
  chapterId: z.uuid('Invalid chapter ID format'),
  /** Optional short name for the lesson, shown in the teacher's list. */
  title: z.string().trim().min(1, 'title must not be empty').max(200).optional(),
  taughtMaterial: z
    .string({ error: 'taughtMaterial is required' })
    .trim()
    .min(1, 'taughtMaterial must not be empty')
    .max(
      MAX_TAUGHT_MATERIAL_LENGTH,
      `taughtMaterial must be at most ${String(MAX_TAUGHT_MATERIAL_LENGTH)} characters`,
    ),
});

export const TAUGHT_CONTENT_TYPES = ['notes', 'quiz'] as const;

/** Body for POST /api/v1/taught-materials/:topicId/content: store the notes or quiz JSON. */
export const saveTaughtContentSchema = z.object({
  type: z.enum(TAUGHT_CONTENT_TYPES, { error: 'type must be "notes" or "quiz"' }),
  data: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())], {
    error: 'data must be a JSON object or array',
  }),
});

/** Query for GET /api/v1/taught-materials: newest first, without the full text. */
export const listTaughtMaterialsQuerySchema = z.object({
  /** super_admin only; teachers always see their own school. */
  schoolId: z.uuid('Invalid school ID format').optional(),
  gradeId: z.uuid('Invalid grade ID format').optional(),
  subjectId: z.uuid('Invalid subject ID format').optional(),
  chapterId: z.uuid('Invalid chapter ID format').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const topicIdParamSchema = z.object({ topicId });

export type CreateTaughtMaterialInput = z.infer<typeof createTaughtMaterialSchema>;
export type ListTaughtMaterialsQuery = z.infer<typeof listTaughtMaterialsQuerySchema>;
export type SaveTaughtContentInput = z.infer<typeof saveTaughtContentSchema>;
export type TaughtContentType = (typeof TAUGHT_CONTENT_TYPES)[number];
