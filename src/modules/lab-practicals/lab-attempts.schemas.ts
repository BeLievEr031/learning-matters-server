import { z } from 'zod';

/** POST /students/me/lab-practicals/:practicalId/attempts (fields of the lab's PracticalSummary). */
export const submitLabAttemptSchema = z.object({
  clientAttemptId: z.uuid('clientAttemptId must be a UUID'),
  score: z.coerce.number().int().min(0).max(100),
  completed: z.boolean(),
  completedSteps: z.coerce.number().int().min(0).max(500),
  totalSteps: z.coerce.number().int().min(1).max(500),
  mistakes: z.coerce.number().int().min(0).max(10_000),
  hintsUsed: z.coerce.number().int().min(0).max(10_000),
  durationMs: z.coerce
    .number()
    .int()
    .min(0)
    .max(24 * 60 * 60 * 1000),
  /** Observations, tables, conclusion. Kept as sent, size-limited. */
  summary: z
    .record(z.string(), z.unknown())
    .refine((v) => JSON.stringify(v).length <= 100_000, 'summary is too large')
    .optional(),
});

export const listLabAttemptsQuerySchema = z.object({
  practicalId: z.uuid('Invalid practical ID format').optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type SubmitLabAttemptInput = z.infer<typeof submitLabAttemptSchema>;
export type ListLabAttemptsQuery = z.infer<typeof listLabAttemptsQuerySchema>;
