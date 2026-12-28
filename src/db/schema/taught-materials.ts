import { pgTable, uuid, text, jsonb, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { schools } from './schools.js';
import { grades } from './grades.js';
import { subjects } from './subjects.js';
import { chapters } from './chapters.js';
import { users } from './users.js';

/**
 * What a teacher taught in one lesson (a topic of a chapter), with the AI
 * notes and quiz generated from it. Looked up by `topicId`, which is unique
 * among materials that are not deleted.
 */
export const taughtMaterials = pgTable(
  'taught_materials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    topicId: text('topic_id').notNull(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    gradeId: uuid('grade_id')
      .notNull()
      .references(() => grades.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    chapterId: uuid('chapter_id')
      .notNull()
      .references(() => chapters.id, { onDelete: 'cascade' }),
    /** Short name the teacher gives the lesson, e.g. "Ohm's law". */
    title: text('title'),
    /** The taught content as text; can be very large. */
    taughtMaterial: text('taught_material').notNull(),
    /** AI notes JSON, stored by POST /:topicId/content. */
    notes: jsonb('notes'),
    /** AI quiz JSON, stored by POST /:topicId/content. */
    quiz: jsonb('quiz'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    // Unique among live rows, so a deleted topic id can be reused.
    uniqueIndex('taught_materials_topic_id_unique_idx')
      .on(table.topicId)
      .where(sql`${table.deletedAt} IS NULL`),
    index('taught_materials_school_id_idx').on(table.schoolId),
    index('taught_materials_grade_subject_idx').on(table.gradeId, table.subjectId),
    index('taught_materials_chapter_id_idx').on(table.chapterId),
    index('taught_materials_deleted_at_idx').on(table.deletedAt),
  ],
);

export type TaughtMaterial = typeof taughtMaterials.$inferSelect;
export type NewTaughtMaterial = typeof taughtMaterials.$inferInsert;
