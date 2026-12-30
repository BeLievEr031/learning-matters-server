import { and, desc, eq, count, sql } from 'drizzle-orm';
import { db } from '../../db/pool.js';
import {
  quizAttempts,
  type NewQuizAttempt,
  type QuizAttempt,
} from '../../db/schema/quiz-attempts.js';
import { taughtMaterials } from '../../db/schema/taught-materials.js';
import { subjects } from '../../db/schema/subjects.js';

export interface AttemptListRow {
  id: string;
  topicId: string;
  lessonTitle: string | null;
  subjectId: string;
  subjectName: string;
  score: number;
  maxScore: number;
  correctCount: number;
  questionCount: number;
  durationSec: number | null;
  submittedAt: Date;
}

export class QuizAttemptsRepository {
  async findByClientId(studentId: string, clientAttemptId: string): Promise<QuizAttempt | null> {
    const rows = await db
      .select()
      .from(quizAttempts)
      .where(
        and(
          eq(quizAttempts.studentId, studentId),
          eq(quizAttempts.clientAttemptId, clientAttemptId),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  /**
   * Inserts an attempt. A duplicate (same student + clientAttemptId, e.g. an
   * offline retry) returns the attempt already stored.
   */
  async create(data: NewQuizAttempt): Promise<QuizAttempt> {
    const rows = await db.insert(quizAttempts).values(data).onConflictDoNothing().returning();
    const created = rows[0];
    if (created) return created;
    const existing = await this.findByClientId(data.studentId, data.clientAttemptId);
    if (!existing) throw new Error('Failed to store quiz attempt');
    return existing;
  }

  /** One attempt of a student, with the topic id of its lesson. */
  async findForStudent(
    attemptId: string,
    studentId: string,
  ): Promise<{ attempt: QuizAttempt; topicId: string } | null> {
    const rows = await db
      .select({ attempt: quizAttempts, topicId: taughtMaterials.topicId })
      .from(quizAttempts)
      .innerJoin(taughtMaterials, eq(taughtMaterials.id, quizAttempts.taughtMaterialId))
      .where(and(eq(quizAttempts.id, attemptId), eq(quizAttempts.studentId, studentId)))
      .limit(1);
    return rows[0] ?? null;
  }

  /** Best score (as a fraction of max) and number of attempts for one lesson. */
  async bestFor(
    studentId: string,
    taughtMaterialId: string,
  ): Promise<{ bestPercent: number; attempts: number } | null> {
    const rows = await db
      .select({
        // Best share of marks, so attempts stay comparable if the quiz changed.
        best: sql<number | null>`max(${quizAttempts.score} / nullif(${quizAttempts.maxScore}, 0))`,
        attempts: count(),
      })
      .from(quizAttempts)
      .where(
        and(
          eq(quizAttempts.studentId, studentId),
          eq(quizAttempts.taughtMaterialId, taughtMaterialId),
        ),
      );
    const row = rows[0];
    if (!row || row.attempts === 0 || row.best === null) return null;
    return { bestPercent: Math.round(row.best * 100), attempts: row.attempts };
  }

  async list(studentId: string, limit: number, topicId?: string): Promise<AttemptListRow[]> {
    const conditions = [eq(quizAttempts.studentId, studentId)];
    if (topicId) conditions.push(eq(taughtMaterials.topicId, topicId));
    return db
      .select({
        id: quizAttempts.id,
        topicId: taughtMaterials.topicId,
        lessonTitle: taughtMaterials.title,
        subjectId: taughtMaterials.subjectId,
        subjectName: subjects.name,
        score: quizAttempts.score,
        maxScore: quizAttempts.maxScore,
        correctCount: quizAttempts.correctCount,
        questionCount: quizAttempts.questionCount,
        durationSec: quizAttempts.durationSec,
        submittedAt: quizAttempts.submittedAt,
      })
      .from(quizAttempts)
      .innerJoin(taughtMaterials, eq(taughtMaterials.id, quizAttempts.taughtMaterialId))
      .innerJoin(subjects, eq(subjects.id, taughtMaterials.subjectId))
      .where(and(...conditions))
      .orderBy(desc(quizAttempts.submittedAt))
      .limit(limit);
  }
}

export const quizAttemptsRepository = new QuizAttemptsRepository();
