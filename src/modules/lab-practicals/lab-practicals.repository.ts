import {
  and,
  asc,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db } from '../../db/pool.js';
import type { Transaction } from '../../db/transaction.js';
import {
  labPracticalGrades,
  labPracticals,
  type LabPractical,
  type LabPracticalStatus,
} from '../../db/schema/lab-practicals.js';
import { grades } from '../../db/schema/grades.js';
import { gradeSubjects, subjects } from '../../db/schema/subjects.js';
import type { CursorPayload } from '../../lib/pagination.js';

export interface LabPracticalGradeInfo {
  id: string;
  name: string;
  gradeNumber: number;
  section: string | null;
}

/** List row: practical metadata plus a few fields read from the JSON (no full definition). */
export interface LabPracticalSummaryRow {
  id: string;
  schoolId: string;
  subjectId: string;
  subjectName: string;
  slug: string;
  title: string;
  labSubject: string;
  status: LabPracticalStatus;
  version: number;
  aim: string | null;
  chapter: string | null;
  estimatedTime: number | null;
  stepCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/** One active subject/grade pairing in a school (for the upload form). */
export interface SubjectGradeRow {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  gradeId: string;
  gradeName: string;
  gradeNumber: number;
  section: string | null;
}

export interface LabPracticalFilters {
  schoolId?: string | undefined;
  subjectId?: string | undefined;
  gradeId?: string | undefined;
  status?: LabPracticalStatus | undefined;
  search?: string | undefined;
}

export interface CreateLabPracticalData {
  schoolId: string;
  subjectId: string;
  slug: string;
  title: string;
  labSubject: string;
  schemaVersion: number;
  definition: Record<string, unknown>;
  status: LabPracticalStatus;
  createdBy: string | null;
}

export interface UpdateLabPracticalData {
  subjectId?: string | undefined;
  slug?: string | undefined;
  title?: string | undefined;
  labSubject?: string | undefined;
  schemaVersion?: number | undefined;
  definition?: Record<string, unknown> | undefined;
  status?: LabPracticalStatus | undefined;
  /** Increase `version` (the definition was replaced). */
  bumpVersion?: boolean | undefined;
  updatedBy: string | null;
}

const summaryColumns = {
  id: labPracticals.id,
  schoolId: labPracticals.schoolId,
  subjectId: labPracticals.subjectId,
  subjectName: subjects.name,
  slug: labPracticals.slug,
  title: labPracticals.title,
  labSubject: labPracticals.labSubject,
  status: labPracticals.status,
  version: labPracticals.version,
  aim: sql<string | null>`${labPracticals.definition}->>'aim'`,
  chapter: sql<string | null>`${labPracticals.definition}->>'chapter'`,
  estimatedTime: sql<number | null>`(${labPracticals.definition}->>'estimatedTime')::int`,
  stepCount: sql<number>`coalesce(jsonb_array_length(${labPracticals.definition}->'steps'), 0)::int`,
  createdAt: labPracticals.createdAt,
  updatedAt: labPracticals.updatedAt,
};

export class LabPracticalsRepository {
  async findById(id: string): Promise<LabPractical | null> {
    const rows = await db
      .select()
      .from(labPracticals)
      .where(and(eq(labPracticals.id, id), isNull(labPracticals.deletedAt)))
      .limit(1);
    return rows[0] ?? null;
  }

  async findBySchoolAndSlug(schoolId: string, slug: string): Promise<LabPractical | null> {
    const rows = await db
      .select()
      .from(labPracticals)
      .where(
        and(
          eq(labPracticals.schoolId, schoolId),
          eq(labPracticals.slug, slug),
          isNull(labPracticals.deletedAt),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async create(
    data: CreateLabPracticalData,
    gradeIds: string[],
    tx: Transaction,
  ): Promise<LabPractical> {
    const rows = await tx.insert(labPracticals).values(data).returning();
    const practical = rows[0];
    if (!practical) throw new Error('Insert into lab_practicals returned no row');
    await tx.insert(labPracticalGrades).values(
      gradeIds.map((gradeId) => ({
        practicalId: practical.id,
        gradeId,
        schoolId: data.schoolId,
      })),
    );
    return practical;
  }

  async update(
    id: string,
    data: UpdateLabPracticalData,
    tx: Transaction,
  ): Promise<LabPractical | null> {
    const { bumpVersion, ...fields } = data;
    const values: Partial<typeof labPracticals.$inferInsert> = { updatedAt: new Date() };
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) (values as Record<string, unknown>)[key] = value;
    }
    if (bumpVersion) values.version = sql`${labPracticals.version} + 1` as unknown as number;

    const rows = await tx
      .update(labPracticals)
      .set(values)
      .where(and(eq(labPracticals.id, id), isNull(labPracticals.deletedAt)))
      .returning();
    return rows[0] ?? null;
  }

  /** Replaces the practical's grade list. */
  async replaceGrades(
    practicalId: string,
    schoolId: string,
    gradeIds: string[],
    tx: Transaction,
  ): Promise<void> {
    await tx.delete(labPracticalGrades).where(eq(labPracticalGrades.practicalId, practicalId));
    await tx
      .insert(labPracticalGrades)
      .values(gradeIds.map((gradeId) => ({ practicalId, gradeId, schoolId })));
  }

  async softDelete(id: string): Promise<boolean> {
    const rows = await db
      .update(labPracticals)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(labPracticals.id, id), isNull(labPracticals.deletedAt)))
      .returning({ id: labPracticals.id });
    return rows.length > 0;
  }

  /** Grades for each practical, keyed by practical id. */
  async gradesFor(practicalIds: string[]): Promise<Map<string, LabPracticalGradeInfo[]>> {
    const map = new Map<string, LabPracticalGradeInfo[]>();
    if (practicalIds.length === 0) return map;
    const rows = await db
      .select({
        practicalId: labPracticalGrades.practicalId,
        id: grades.id,
        name: grades.name,
        gradeNumber: grades.gradeNumber,
        section: grades.section,
      })
      .from(labPracticalGrades)
      .innerJoin(grades, eq(labPracticalGrades.gradeId, grades.id))
      .where(and(inArray(labPracticalGrades.practicalId, practicalIds), isNull(grades.deletedAt)))
      .orderBy(asc(grades.gradeNumber), asc(grades.section));
    for (const { practicalId, ...grade } of rows) {
      const list = map.get(practicalId) ?? [];
      list.push(grade);
      map.set(practicalId, list);
    }
    return map;
  }

  async isSharedWithGrade(practicalId: string, gradeId: string): Promise<boolean> {
    const rows = await db
      .select({ id: labPracticalGrades.id })
      .from(labPracticalGrades)
      .where(
        and(
          eq(labPracticalGrades.practicalId, practicalId),
          eq(labPracticalGrades.gradeId, gradeId),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** Active subjects of a school with the active grades that teach them. */
  async subjectGradePairs(schoolId: string): Promise<SubjectGradeRow[]> {
    return db
      .select({
        subjectId: subjects.id,
        subjectName: subjects.name,
        subjectCode: subjects.code,
        gradeId: grades.id,
        gradeName: grades.name,
        gradeNumber: grades.gradeNumber,
        section: grades.section,
      })
      .from(gradeSubjects)
      .innerJoin(subjects, eq(gradeSubjects.subjectId, subjects.id))
      .innerJoin(grades, eq(gradeSubjects.gradeId, grades.id))
      .where(
        and(
          eq(gradeSubjects.schoolId, schoolId),
          eq(gradeSubjects.status, 'active'),
          eq(subjects.status, 'active'),
          isNull(subjects.deletedAt),
          eq(grades.status, 'active'),
          isNull(grades.deletedAt),
        ),
      )
      .orderBy(asc(subjects.name), asc(grades.gradeNumber), asc(grades.section));
  }

  async subjectName(subjectId: string): Promise<string | null> {
    const rows = await db
      .select({ name: subjects.name })
      .from(subjects)
      .where(eq(subjects.id, subjectId))
      .limit(1);
    return rows[0]?.name ?? null;
  }

  /**
   * Lists practicals newest first with cursor pagination. Fetches `limit + 1`
   * rows so the caller can detect another page.
   */
  async list(
    filters: LabPracticalFilters,
    limit: number,
    cursor?: CursorPayload,
  ): Promise<LabPracticalSummaryRow[]> {
    const conditions: (SQL | undefined)[] = [isNull(labPracticals.deletedAt)];
    if (filters.schoolId) conditions.push(eq(labPracticals.schoolId, filters.schoolId));
    if (filters.subjectId) conditions.push(eq(labPracticals.subjectId, filters.subjectId));
    if (filters.status) conditions.push(eq(labPracticals.status, filters.status));
    if (filters.search) {
      const term = `%${filters.search}%`;
      conditions.push(or(ilike(labPracticals.title, term), ilike(labPracticals.slug, term)));
    }
    if (filters.gradeId) {
      conditions.push(
        exists(
          db
            .select({ one: sql`1` })
            .from(labPracticalGrades)
            .where(
              and(
                eq(labPracticalGrades.practicalId, labPracticals.id),
                eq(labPracticalGrades.gradeId, filters.gradeId),
              ),
            ),
        ),
      );
    }
    if (cursor) {
      conditions.push(
        or(
          lt(labPracticals.createdAt, cursor.createdAt),
          and(eq(labPracticals.createdAt, cursor.createdAt), lt(labPracticals.id, cursor.id)),
        ),
      );
    }

    return db
      .select(summaryColumns)
      .from(labPracticals)
      .innerJoin(subjects, eq(labPracticals.subjectId, subjects.id))
      .where(and(...conditions))
      .orderBy(desc(labPracticals.createdAt), desc(labPracticals.id))
      .limit(limit + 1);
  }
}

export const labPracticalsRepository = new LabPracticalsRepository();
