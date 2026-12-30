import {
  pgTable,
  uuid,
  integer,
  doublePrecision,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { students } from './students.js';
import { taughtMaterials } from './taught-materials.js';

/**
 * A student's submitted attempt at a lesson quiz, graded on the server.
 * `clientAttemptId` comes from the app, so a retried submission (bad network)
 * returns the same attempt instead of counting twice.
 */
export const quizAttempts = pgTable(
  'quiz_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    taughtMaterialId: uuid('taught_material_id')
      .notNull()
      .references(() => taughtMaterials.id, { onDelete: 'cascade' }),
    clientAttemptId: uuid('client_attempt_id').notNull(),
    /** The student's answers, keyed by question id. */
    answers: jsonb('answers').notNull(),
    /** Per-question results, including the correct answers shown in review. */
    results: jsonb('results').notNull(),
    score: doublePrecision('score').notNull(),
    maxScore: doublePrecision('max_score').notNull(),
    correctCount: integer('correct_count').notNull(),
    questionCount: integer('question_count').notNull(),
    durationSec: integer('duration_sec'),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('quiz_attempts_student_client_unique_idx').on(
      table.studentId,
      table.clientAttemptId,
    ),
    index('quiz_attempts_student_material_idx').on(table.studentId, table.taughtMaterialId),
    index('quiz_attempts_student_submitted_idx').on(table.studentId, table.submittedAt),
  ],
);

export type QuizAttempt = typeof quizAttempts.$inferSelect;
export type NewQuizAttempt = typeof quizAttempts.$inferInsert;
