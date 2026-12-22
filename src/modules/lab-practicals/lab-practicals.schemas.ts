import { z } from 'zod';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '../../config/constants.js';

export const LAB_PRACTICAL_STATUSES = ['draft', 'published', 'archived'] as const;

/** Grades a practical is shared with: at least one, no duplicates. */
const gradeIdsSchema = z
  .array(z.uuid('Invalid grade ID format'))
  .min(1, 'Choose at least one grade')
  .max(50, 'At most 50 grades')
  .refine((ids) => new Set(ids).size === ids.length, 'Duplicate grade IDs');

/** The practical JSON itself; its contents are checked by the lab schema in the service. */
const definitionSchema = z.record(z.string(), z.unknown(), {
  error: 'definition must be the practical JSON object',
});

/** Body for POST /api/v1/lab-practicals (super_admin). */
export const createLabPracticalSchema = z.object({
  schoolId: z.uuid('Invalid school ID format'),
  subjectId: z.uuid('Invalid subject ID format'),
  gradeIds: gradeIdsSchema,
  definition: definitionSchema,
  status: z.enum(LAB_PRACTICAL_STATUSES).default('published'),
});

/** Body for PATCH /api/v1/lab-practicals/:practicalId (super_admin). */
export const updateLabPracticalSchema = z
  .object({
    subjectId: z.uuid('Invalid subject ID format').optional(),
    gradeIds: gradeIdsSchema.optional(),
    definition: definitionSchema.optional(),
    status: z.enum(LAB_PRACTICAL_STATUSES).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'Provide at least one of subjectId, gradeIds, definition or status',
  });

/** Body for POST /api/v1/lab-practicals/validate: check a practical JSON without saving. */
export const validateLabPracticalSchema = z.object({
  definition: z.unknown(),
});

const listBase = {
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().optional(),
  gradeId: z.uuid('Invalid grade ID format').optional(),
  status: z.enum(LAB_PRACTICAL_STATUSES).optional(),
  search: z.string().trim().max(255).optional(),
};

/** Query for GET /api/v1/lab-practicals. `schoolId` is honoured for super_admin only. */
export const listLabPracticalsQuerySchema = z.object({
  ...listBase,
  schoolId: z.uuid('Invalid school ID format').optional(),
  subjectId: z.uuid('Invalid subject ID format').optional(),
});

/** Query for GET /api/v1/lab-practicals/form-options. */
export const formOptionsQuerySchema = z.object({
  schoolId: z.uuid('Invalid school ID format'),
});

/** Query for GET /api/v1/subjects/:subjectId/practicals. */
export const listSubjectPracticalsQuerySchema = z.object(listBase);

/** Query for GET /api/v1/students/me/lab-practicals. */
export const listMyPracticalsQuerySchema = z.object({
  subjectId: z.uuid('Invalid subject ID format').optional(),
});

export const practicalIdParamSchema = z.object({
  practicalId: z.uuid('Invalid practical ID format'),
});

export const subjectIdParamSchema = z.object({
  subjectId: z.uuid('Invalid subject ID format'),
});

export type CreateLabPracticalInput = z.infer<typeof createLabPracticalSchema>;
export type UpdateLabPracticalInput = z.infer<typeof updateLabPracticalSchema>;
export type ListLabPracticalsQuery = z.infer<typeof listLabPracticalsQuerySchema>;
export type ListSubjectPracticalsQuery = z.infer<typeof listSubjectPracticalsQuerySchema>;
export type ListMyPracticalsQuery = z.infer<typeof listMyPracticalsQuerySchema>;
