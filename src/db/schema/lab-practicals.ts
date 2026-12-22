import {
  pgTable,
  uuid,
  text,
  integer,
  jsonb,
  timestamp,
  pgEnum,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { schools } from './schools.js';
import { subjects } from './subjects.js';
import { grades } from './grades.js';
import { users } from './users.js';

export const labPracticalStatusEnum = pgEnum('lab_practical_status', [
  'draft',
  'published',
  'archived',
]);

/**
 * Virtual-lab practical uploaded by a super admin for one school and subject.
 * `definition` holds the practical JSON (schema v1, validated on write);
 * `version` increases every time the definition is replaced.
 */
export const labPracticals = pgTable(
  'lab_practicals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    /** The practical's own `id` from its JSON, unique per school. */
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    /** Virtual-lab subject the practical runs in (e.g. "chemistry"). */
    labSubject: text('lab_subject').notNull(),
    schemaVersion: integer('schema_version').notNull(),
    definition: jsonb('definition').$type<Record<string, unknown>>().notNull(),
    status: labPracticalStatusEnum('status').default('published').notNull(),
    version: integer('version').default(1).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    uniqueIndex('lab_practicals_school_slug_idx')
      .on(table.schoolId, table.slug)
      .where(sql`${table.deletedAt} IS NULL`),
    index('lab_practicals_school_id_idx').on(table.schoolId),
    index('lab_practicals_subject_status_idx').on(table.subjectId, table.status),
    index('lab_practicals_created_at_id_idx').on(table.createdAt, table.id),
    index('lab_practicals_deleted_at_idx').on(table.deletedAt),
  ],
);

/** Grades a practical is shared with (one practical can serve several grades). */
export const labPracticalGrades = pgTable(
  'lab_practical_grades',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    practicalId: uuid('practical_id')
      .notNull()
      .references(() => labPracticals.id, { onDelete: 'cascade' }),
    gradeId: uuid('grade_id')
      .notNull()
      .references(() => grades.id, { onDelete: 'cascade' }),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('lab_practical_grades_practical_grade_idx').on(table.practicalId, table.gradeId),
    index('lab_practical_grades_grade_id_idx').on(table.gradeId),
  ],
);

export type LabPractical = typeof labPracticals.$inferSelect;
export type NewLabPractical = typeof labPracticals.$inferInsert;
export type LabPracticalStatus = (typeof labPracticalStatusEnum.enumValues)[number];
export type LabPracticalGrade = typeof labPracticalGrades.$inferSelect;
