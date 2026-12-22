import { z } from 'zod';
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  createLabPracticalSchema,
  formOptionsQuerySchema,
  listLabPracticalsQuerySchema,
  listMyPracticalsQuerySchema,
  listSubjectPracticalsQuerySchema,
  practicalIdParamSchema,
  subjectIdParamSchema,
  updateLabPracticalSchema,
} from '../modules/lab-practicals/lab-practicals.schemas.js';

interface Shared {
  bearerAuth: { name: string };
  ErrorResponseSchema: z.ZodType;
  PageInfoSchema: z.ZodType;
  PaginationMetaSchema: z.ZodType;
}

/**
 * OpenAPI paths for virtual-lab practicals. Called from `openapi.ts` (kept in a
 * separate file so the lab docs can be maintained on their own).
 */
export function registerLabPracticalPaths(registry: OpenAPIRegistry, shared: Shared): void {
  const { bearerAuth, ErrorResponseSchema, PageInfoSchema, PaginationMetaSchema } = shared;
  const security = [{ [bearerAuth.name]: [] }];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const error = (description: string) => ({ description, ...json(ErrorResponseSchema) });

  const StatusSchema = z.enum(['draft', 'published', 'archived']).openapi('LabPracticalStatus');

  const GradeInfoSchema = z
    .object({
      id: z.uuid(),
      name: z.string().openapi({ example: 'Grade 10 - A' }),
      gradeNumber: z.number().int().openapi({ example: 10 }),
      section: z.string().nullable().openapi({ example: 'A' }),
    })
    .openapi('LabPracticalGrade');

  const common = {
    id: z.uuid(),
    schoolId: z.uuid(),
    subjectId: z.uuid(),
    subjectName: z.string().nullable().openapi({ example: 'Science' }),
    slug: z.string().openapi({ example: 'zinc-dilute-sulphuric-acid' }),
    title: z.string().openapi({ example: 'Reaction of zinc with dilute sulphuric acid' }),
    labSubject: z.string().openapi({ example: 'chemistry' }),
    status: StatusSchema,
    version: z.number().int().openapi({ example: 1 }),
    grades: z.array(GradeInfoSchema),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  };

  const SummarySchema = z
    .object({
      ...common,
      aim: z.string().nullable(),
      chapter: z.string().nullable(),
      estimatedTime: z.number().int().nullable().openapi({ example: 15 }),
      stepCount: z.number().int().openapi({ example: 5 }),
    })
    .openapi('LabPracticalSummary');

  const DetailSchema = z
    .object({
      ...common,
      schemaVersion: z.number().int().openapi({ example: 1 }),
      definition: z
        .record(z.string(), z.unknown())
        .openapi({ description: 'The practical JSON (schema v1)' }),
      createdBy: z.uuid().nullable(),
      updatedBy: z.uuid().nullable(),
      deletedAt: z.iso.datetime().nullable(),
    })
    .openapi('LabPracticalDetail');

  const PageSchema = z.object({
    success: z.boolean(),
    data: z.array(SummarySchema),
    pageInfo: PageInfoSchema,
    meta: PaginationMetaSchema.optional(),
  });

  const ValidationReportSchema = z
    .object({
      valid: z.boolean(),
      errors: z.array(
        z.object({
          path: z.string().openapi({ example: 'steps[2].action.target' }),
          message: z.string().openapi({ example: 'is required for a "pour" step' }),
        }),
      ),
      summary: z
        .object({
          id: z.string(),
          title: z.string(),
          subject: z.string(),
          grade: z.string(),
          steps: z.number().int(),
        })
        .optional(),
    })
    .openapi('LabPracticalValidationReport');

  const tags = ['Lab Practicals'];

  registry.registerPath({
    method: 'post',
    path: '/api/v1/lab-practicals/validate',
    tags,
    summary: 'Check a practical JSON without saving it (super_admin)',
    security,
    request: { body: json(z.object({ definition: z.record(z.string(), z.unknown()) })) },
    responses: {
      200: {
        description: 'Validation report',
        ...json(z.object({ data: ValidationReportSchema })),
      },
      403: error('Only super admins can upload practicals'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/lab-practicals',
    tags,
    summary:
      'Upload a practical for a school and subject, shared with one or more grades (super_admin)',
    description:
      'The subject must belong to the school and be taught in every selected grade. The practical JSON `id` must be unique within the school. Invalid JSON returns 400 with `details.errors` listing each problem and its JSON path.',
    security,
    request: { body: json(createLabPracticalSchema) },
    responses: {
      201: { description: 'Practical created', ...json(z.object({ data: DetailSchema })) },
      400: error('Invalid request, invalid practical JSON, or a grade that cannot use the subject'),
      403: error('Only super admins can upload practicals'),
      404: error('School or subject not found'),
      409: error('A practical with the same JSON id already exists in this school'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/lab-practicals/form-options',
    tags,
    summary:
      'Subjects of a school with the grades that teach them, for the upload form (super_admin)',
    security,
    request: { query: formOptionsQuerySchema },
    responses: {
      200: {
        description: 'Subjects and grades',
        ...json(
          z.object({
            data: z.object({
              subjects: z.array(
                z.object({
                  id: z.uuid(),
                  name: z.string(),
                  code: z.string(),
                  grades: z.array(GradeInfoSchema),
                }),
              ),
            }),
          }),
        ),
      },
      403: error('Only super admins'),
      404: error('School not found'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/lab-practicals',
    tags,
    summary: 'List practicals (super_admin: any school; school staff: own school)',
    security,
    request: { query: listLabPracticalsQuerySchema },
    responses: {
      200: { description: 'Page of practicals', ...json(PageSchema) },
      403: error('Role not allowed'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/lab-practicals/{practicalId}',
    tags,
    summary: "Get a practical with its JSON (staff of the practical's school)",
    security,
    request: { params: practicalIdParamSchema },
    responses: {
      200: { description: 'Practical', ...json(z.object({ data: DetailSchema })) },
      403: error('Another school'),
      404: error('Practical not found'),
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/lab-practicals/{practicalId}',
    tags,
    summary: 'Replace the JSON, change subject, grades or status (super_admin)',
    description:
      'Replacing `definition` increases `version`. `gradeIds` replaces the whole grade list.',
    security,
    request: { params: practicalIdParamSchema, body: json(updateLabPracticalSchema) },
    responses: {
      200: { description: 'Updated practical', ...json(z.object({ data: DetailSchema })) },
      400: error('Invalid request or practical JSON'),
      403: error('Only super admins can edit practicals'),
      404: error('Practical not found'),
      409: error('Another practical in the school already uses this JSON id'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/lab-practicals/{practicalId}',
    tags,
    summary: 'Soft-delete a practical (super_admin)',
    security,
    request: { params: practicalIdParamSchema },
    responses: {
      204: { description: 'Practical deleted' },
      403: error('Only super admins can delete practicals'),
      404: error('Practical not found'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/subjects/{subjectId}/practicals',
    tags,
    summary: 'All practicals uploaded for a subject (school staff)',
    security,
    request: { params: subjectIdParamSchema, query: listSubjectPracticalsQuerySchema },
    responses: {
      200: { description: 'Page of practicals', ...json(PageSchema) },
      403: error('Another school or role not allowed'),
      404: error('Subject not found'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/students/me/lab-practicals',
    tags,
    summary: "Published practicals shared with the student's grade (student)",
    security,
    request: { query: listMyPracticalsQuerySchema },
    responses: {
      200: { description: 'Practicals', ...json(z.object({ data: z.array(SummarySchema) })) },
      403: error('Not a student, or the account is inactive'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/students/me/lab-practicals/{practicalId}',
    tags,
    summary: "One practical with its JSON, if shared with the student's grade (student)",
    security,
    request: { params: practicalIdParamSchema },
    responses: {
      200: { description: 'Practical', ...json(z.object({ data: DetailSchema })) },
      404: error('Not found, not published, or not shared with this grade'),
    },
  });
}
