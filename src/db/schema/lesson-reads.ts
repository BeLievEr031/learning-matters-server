import { pgTable, uuid, integer, timestamp, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { students } from './students.js';
import { taughtMaterials } from './taught-materials.js';

/**
 * A student's reading of a lesson's notes (one row per student and lesson).
 * Drives "new" badges, "continue reading" and streaks in the student app.
 */
export const lessonReads = pgTable(
  'lesson_reads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    taughtMaterialId: uuid('taught_material_id')
      .notNull()
      .references(() => taughtMaterials.id, { onDelete: 'cascade' }),
    /** Furthest point reached in the notes, 0–100. */
    progress: integer('progress').notNull().default(0),
    firstReadAt: timestamp('first_read_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
    lastReadAt: timestamp('last_read_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
    /** Set the first time progress reaches 100. */
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    uniqueIndex('lesson_reads_student_material_unique_idx').on(
      table.studentId,
      table.taughtMaterialId,
    ),
    index('lesson_reads_student_last_read_idx').on(table.studentId, table.lastReadAt),
  ],
);

export type LessonRead = typeof lessonReads.$inferSelect;
