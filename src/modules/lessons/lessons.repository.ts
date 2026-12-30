import { and, desc, eq, gte, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/pool.js';
import { taughtMaterials } from '../../db/schema/taught-materials.js';
import { subjects } from '../../db/schema/subjects.js';
import { chapters } from '../../db/schema/chapters.js';
import { users } from '../../db/schema/users.js';
import { lessonReads, type LessonRead } from '../../db/schema/lesson-reads.js';

/** Lesson fields shared by the list and the detail. */
export interface LessonRow {
  id: string;
  topicId: string;
  title: string | null;
  subjectId: string;
  subjectName: string;
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  teacherName: string | null;
  createdAt: Date;
  updatedAt: Date;
  hasNotes: boolean;
  hasQuiz: boolean;
  readProgress: number | null;
  lastReadAt: Date | null;
}

export interface LessonDetailRow extends LessonRow {
  notes: unknown;
  quiz: unknown;
}

export interface LessonListFilters {
  gradeId: string;
  studentId: string;
  subjectId?: string | undefined;
  chapterId?: string | undefined;
  /** Start (inclusive) and end (exclusive) of a day, in UTC. */
  from?: Date | undefined;
  to?: Date | undefined;
  /** Only lessons created before this (cursor for "load more"). */
  before?: Date | undefined;
  limit: number;
}

const teacherName = sql<
  string | null
>`nullif(trim(concat_ws(' ', ${users.firstName}, ${users.lastName})), '')`;

const baseColumns = {
  id: taughtMaterials.id,
  topicId: taughtMaterials.topicId,
  title: taughtMaterials.title,
  subjectId: taughtMaterials.subjectId,
  subjectName: subjects.name,
  chapterId: taughtMaterials.chapterId,
  chapterNumber: chapters.chapterNumber,
  chapterTitle: chapters.title,
  teacherName,
  createdAt: taughtMaterials.createdAt,
  updatedAt: taughtMaterials.updatedAt,
  hasNotes: sql<boolean>`${taughtMaterials.notes} is not null`,
  hasQuiz: sql<boolean>`${taughtMaterials.quiz} is not null`,
  readProgress: lessonReads.progress,
  lastReadAt: lessonReads.lastReadAt,
};

/** Joins a taught_materials query with subject, chapter, author and this student's reading. */
const readJoin = (studentId: string) =>
  and(eq(lessonReads.taughtMaterialId, taughtMaterials.id), eq(lessonReads.studentId, studentId));

export class LessonsRepository {
  /**
   * Lessons for a grade, newest first. Only lessons whose notes are ready are
   * listed, so students never open an empty lesson.
   */
  async list(filters: LessonListFilters): Promise<LessonRow[]> {
    const conditions: SQL[] = [
      eq(taughtMaterials.gradeId, filters.gradeId),
      isNull(taughtMaterials.deletedAt),
      isNull(chapters.deletedAt),
      sql`${taughtMaterials.notes} is not null`,
    ];
    if (filters.subjectId) conditions.push(eq(taughtMaterials.subjectId, filters.subjectId));
    if (filters.chapterId) conditions.push(eq(taughtMaterials.chapterId, filters.chapterId));
    if (filters.from) conditions.push(gte(taughtMaterials.createdAt, filters.from));
    if (filters.to) conditions.push(lt(taughtMaterials.createdAt, filters.to));
    if (filters.before) conditions.push(lt(taughtMaterials.createdAt, filters.before));

    return await db
      .select(baseColumns)
      .from(taughtMaterials)
      .innerJoin(subjects, eq(subjects.id, taughtMaterials.subjectId))
      .innerJoin(chapters, eq(chapters.id, taughtMaterials.chapterId))
      .leftJoin(users, eq(users.id, taughtMaterials.createdBy))
      .leftJoin(lessonReads, readJoin(filters.studentId))
      .where(and(...conditions))
      .orderBy(desc(taughtMaterials.createdAt), desc(taughtMaterials.id))
      .limit(filters.limit);
  }

  /** One lesson of a grade by topic id, with its notes and quiz JSON. */
  async findForGrade(
    topicId: string,
    gradeId: string,
    studentId: string,
  ): Promise<LessonDetailRow | null> {
    const rows = await db
      .select({ ...baseColumns, notes: taughtMaterials.notes, quiz: taughtMaterials.quiz })
      .from(taughtMaterials)
      .innerJoin(subjects, eq(subjects.id, taughtMaterials.subjectId))
      .innerJoin(chapters, eq(chapters.id, taughtMaterials.chapterId))
      .leftJoin(users, eq(users.id, taughtMaterials.createdBy))
      .leftJoin(lessonReads, readJoin(studentId))
      .where(
        and(
          eq(taughtMaterials.topicId, topicId),
          eq(taughtMaterials.gradeId, gradeId),
          isNull(taughtMaterials.deletedAt),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  /**
   * Local days (YYYY-MM-DD) in [from, to) that have at least one lesson with notes.
   * `tzMinutes` is the student's UTC offset, so days match their calendar.
   */
  async lessonDays(gradeId: string, from: Date, to: Date, tzMinutes: number): Promise<string[]> {
    const localDay = sql<string>`to_char((${taughtMaterials.createdAt} at time zone 'UTC') + make_interval(mins => ${tzMinutes}), 'YYYY-MM-DD')`;
    const rows = await db
      .selectDistinct({ day: localDay })
      .from(taughtMaterials)
      .where(
        and(
          eq(taughtMaterials.gradeId, gradeId),
          isNull(taughtMaterials.deletedAt),
          sql`${taughtMaterials.notes} is not null`,
          gte(taughtMaterials.createdAt, from),
          lt(taughtMaterials.createdAt, to),
        ),
      );
    return rows.map((r) => r.day).sort();
  }

  /**
   * Records reading. Progress only moves forward; `completedAt` is set the first
   * time it reaches 100.
   */
  async upsertRead(
    studentId: string,
    taughtMaterialId: string,
    progress: number,
  ): Promise<LessonRead> {
    const now = new Date();
    const rows = await db
      .insert(lessonReads)
      .values({
        studentId,
        taughtMaterialId,
        progress,
        firstReadAt: now,
        lastReadAt: now,
        completedAt: progress >= 100 ? now : null,
      })
      .onConflictDoUpdate({
        target: [lessonReads.studentId, lessonReads.taughtMaterialId],
        set: {
          progress: sql`greatest(${lessonReads.progress}, excluded.progress)`,
          lastReadAt: now,
          completedAt: sql`coalesce(${lessonReads.completedAt}, excluded.completed_at)`,
        },
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error('Failed to record lesson read');
    return row;
  }
}

export const lessonsRepository = new LessonsRepository();
