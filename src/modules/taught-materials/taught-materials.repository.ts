import { and, desc, eq, isNull, isNotNull, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/pool.js';
import {
  taughtMaterials,
  type NewTaughtMaterial,
  type TaughtMaterial,
} from '../../db/schema/taught-materials.js';
import { teacherAssignments } from '../../db/schema/teacher-assignments.js';
import type { TaughtContentType } from './taught-materials.schemas.js';

/** Characters of the taught text included in list results. */
export const PREVIEW_LENGTH = 280;

/** A row of the list: everything except the full text, notes and quiz. */
export interface TaughtMaterialSummary {
  id: string;
  topicId: string;
  title: string | null;
  schoolId: string;
  gradeId: string;
  subjectId: string;
  chapterId: string;
  /** The first PREVIEW_LENGTH characters of the taught material. */
  preview: string;
  materialLength: number;
  hasNotes: boolean;
  hasQuiz: boolean;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaughtMaterialFilters {
  schoolId?: string | undefined;
  gradeId?: string | undefined;
  subjectId?: string | undefined;
  chapterId?: string | undefined;
  limit: number;
}

export class TaughtMaterialsRepository {
  /** The live (not deleted) material with this topic id. */
  async findByTopicId(topicId: string): Promise<TaughtMaterial | null> {
    const [row] = await db
      .select()
      .from(taughtMaterials)
      .where(and(eq(taughtMaterials.topicId, topicId), isNull(taughtMaterials.deletedAt)))
      .limit(1);
    return row ?? null;
  }

  /** Live materials matching the filters, newest first, without the large columns. */
  async list(filters: TaughtMaterialFilters): Promise<TaughtMaterialSummary[]> {
    const conditions: SQL[] = [isNull(taughtMaterials.deletedAt)];
    if (filters.schoolId) conditions.push(eq(taughtMaterials.schoolId, filters.schoolId));
    if (filters.gradeId) conditions.push(eq(taughtMaterials.gradeId, filters.gradeId));
    if (filters.subjectId) conditions.push(eq(taughtMaterials.subjectId, filters.subjectId));
    if (filters.chapterId) conditions.push(eq(taughtMaterials.chapterId, filters.chapterId));

    return db
      .select({
        id: taughtMaterials.id,
        topicId: taughtMaterials.topicId,
        title: taughtMaterials.title,
        schoolId: taughtMaterials.schoolId,
        gradeId: taughtMaterials.gradeId,
        subjectId: taughtMaterials.subjectId,
        chapterId: taughtMaterials.chapterId,
        preview: sql<string>`left(${taughtMaterials.taughtMaterial}, ${PREVIEW_LENGTH})`,
        materialLength: sql<number>`char_length(${taughtMaterials.taughtMaterial})::int`,
        hasNotes: sql<boolean>`${isNotNull(taughtMaterials.notes)}`,
        hasQuiz: sql<boolean>`${isNotNull(taughtMaterials.quiz)}`,
        createdBy: taughtMaterials.createdBy,
        createdAt: taughtMaterials.createdAt,
        updatedAt: taughtMaterials.updatedAt,
      })
      .from(taughtMaterials)
      .where(and(...conditions))
      .orderBy(desc(taughtMaterials.createdAt))
      .limit(filters.limit);
  }

  async create(data: NewTaughtMaterial): Promise<TaughtMaterial> {
    const [row] = await db.insert(taughtMaterials).values(data).returning();
    if (!row) throw new Error('Failed to insert taught material');
    return row;
  }

  /** Replaces the notes or the quiz JSON of a live material. */
  async saveContent(
    id: string,
    type: TaughtContentType,
    data: unknown,
  ): Promise<TaughtMaterial | null> {
    const [row] = await db
      .update(taughtMaterials)
      .set({ [type]: data, updatedAt: new Date() })
      .where(and(eq(taughtMaterials.id, id), isNull(taughtMaterials.deletedAt)))
      .returning();
    return row ?? null;
  }

  async softDelete(id: string): Promise<boolean> {
    const rows = await db
      .update(taughtMaterials)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(taughtMaterials.id, id), isNull(taughtMaterials.deletedAt)))
      .returning({ id: taughtMaterials.id });
    return rows.length > 0;
  }

  /** Whether the teacher has an active assignment for this grade and subject. */
  async teacherTeaches(teacherId: string, gradeId: string, subjectId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: teacherAssignments.id })
      .from(teacherAssignments)
      .where(
        and(
          eq(teacherAssignments.teacherId, teacherId),
          eq(teacherAssignments.gradeId, gradeId),
          eq(teacherAssignments.subjectId, subjectId),
          eq(teacherAssignments.status, 'active'),
          isNull(teacherAssignments.deletedAt),
        ),
      )
      .limit(1);
    return Boolean(row);
  }
}

export const taughtMaterialsRepository = new TaughtMaterialsRepository();
