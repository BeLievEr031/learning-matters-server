import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/pool.js';
import {
  taughtMaterials,
  type NewTaughtMaterial,
  type TaughtMaterial,
} from '../../db/schema/taught-materials.js';
import { teacherAssignments } from '../../db/schema/teacher-assignments.js';
import type { TaughtContentType } from './taught-materials.schemas.js';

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
