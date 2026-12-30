import {
  pgTable,
  uuid,
  integer,
  boolean,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { students } from './students.js';
import { labPracticals } from './lab-practicals.js';

/**
 * A student's run of a Virtual Lab practical. The lab engine runs on the phone,
 * so the score (100, −5 per mistake, −3 per hint) is computed there and checked
 * for range here. `clientAttemptId` makes a retried upload safe.
 */
export const labAttempts = pgTable(
  'lab_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    practicalId: uuid('practical_id')
      .notNull()
      .references(() => labPracticals.id, { onDelete: 'cascade' }),
    clientAttemptId: uuid('client_attempt_id').notNull(),
    score: integer('score').notNull(),
    completed: boolean('completed').notNull(),
    completedSteps: integer('completed_steps').notNull(),
    totalSteps: integer('total_steps').notNull(),
    mistakes: integer('mistakes').notNull(),
    hintsUsed: integer('hints_used').notNull(),
    durationSec: integer('duration_sec').notNull(),
    /** Observations, tables and conclusion from the run, for the teacher and the summary screen. */
    summary: jsonb('summary'),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('lab_attempts_student_client_unique_idx').on(
      table.studentId,
      table.clientAttemptId,
    ),
    index('lab_attempts_student_practical_idx').on(table.studentId, table.practicalId),
  ],
);

export type LabAttempt = typeof labAttempts.$inferSelect;
export type NewLabAttempt = typeof labAttempts.$inferInsert;
