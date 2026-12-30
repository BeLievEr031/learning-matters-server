import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/pool.js';
import { labAttempts, type LabAttempt, type NewLabAttempt } from '../../db/schema/lab-attempts.js';
import { labPracticals } from '../../db/schema/lab-practicals.js';

export interface LabAttemptRow extends LabAttempt {
  practicalTitle: string;
}

export class LabAttemptsRepository {
  async findByClientId(studentId: string, clientAttemptId: string): Promise<LabAttempt | null> {
    const rows = await db
      .select()
      .from(labAttempts)
      .where(
        and(eq(labAttempts.studentId, studentId), eq(labAttempts.clientAttemptId, clientAttemptId)),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  /** Inserts; a duplicate clientAttemptId returns the stored attempt. */
  async create(data: NewLabAttempt): Promise<LabAttempt> {
    const rows = await db.insert(labAttempts).values(data).onConflictDoNothing().returning();
    const created = rows[0] ?? (await this.findByClientId(data.studentId, data.clientAttemptId));
    if (!created) throw new Error('Failed to store lab attempt');
    return created;
  }

  async list(studentId: string, limit: number, practicalId?: string): Promise<LabAttemptRow[]> {
    const conditions = [eq(labAttempts.studentId, studentId)];
    if (practicalId) conditions.push(eq(labAttempts.practicalId, practicalId));
    const rows = await db
      .select({ attempt: labAttempts, practicalTitle: labPracticals.title })
      .from(labAttempts)
      .innerJoin(labPracticals, eq(labPracticals.id, labAttempts.practicalId))
      .where(and(...conditions))
      .orderBy(desc(labAttempts.submittedAt))
      .limit(limit);
    return rows.map((r) => ({ ...r.attempt, practicalTitle: r.practicalTitle }));
  }

  /** Best score, attempt count and whether any run was finished, per practical. */
  async bestByPractical(studentId: string) {
    return db
      .select({
        practicalId: labAttempts.practicalId,
        bestScore: sql<number>`max(${labAttempts.score})`.mapWith(Number),
        attempts: sql<number>`count(*)`.mapWith(Number),
        completed: sql<boolean>`bool_or(${labAttempts.completed})`,
      })
      .from(labAttempts)
      .where(eq(labAttempts.studentId, studentId))
      .groupBy(labAttempts.practicalId);
  }
}

export const labAttemptsRepository = new LabAttemptsRepository();
