import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../../db/pool.js';
import { deviceTokens } from '../../db/schema/device-tokens.js';
import { students } from '../../db/schema/students.js';
import { taughtMaterials } from '../../db/schema/taught-materials.js';
import { subjects } from '../../db/schema/subjects.js';
import { quizAttempts } from '../../db/schema/quiz-attempts.js';

export type DevicePlatform = 'android' | 'ios' | 'web';

export interface LessonForPush {
  topicId: string;
  title: string | null;
  gradeId: string;
  subjectName: string;
}

export class NotificationsRepository {
  /** Saves a token for a user; the same token on a new login moves to the new user. */
  async upsertToken(userId: string, token: string, platform: DevicePlatform): Promise<void> {
    await db
      .insert(deviceTokens)
      .values({ userId, token, platform })
      .onConflictDoUpdate({
        target: deviceTokens.token,
        set: { userId, platform, lastSeenAt: new Date() },
      });
  }

  async removeToken(userId: string, token: string): Promise<void> {
    await db
      .delete(deviceTokens)
      .where(and(eq(deviceTokens.userId, userId), eq(deviceTokens.token, token)));
  }

  async deleteTokens(tokens: string[]): Promise<void> {
    if (tokens.length === 0) return;
    await db.delete(deviceTokens).where(inArray(deviceTokens.token, tokens));
  }

  /** Push tokens of the active students of a grade. */
  async tokensForGrade(gradeId: string): Promise<string[]> {
    const rows = await db
      .select({ token: deviceTokens.token })
      .from(deviceTokens)
      .innerJoin(students, eq(students.userId, deviceTokens.userId))
      .where(
        and(
          eq(students.gradeId, gradeId),
          eq(students.status, 'active'),
          isNull(students.deletedAt),
        ),
      );
    return rows.map((r) => r.token);
  }

  async lessonForPush(taughtMaterialId: string): Promise<LessonForPush | null> {
    const rows = await db
      .select({
        topicId: taughtMaterials.topicId,
        title: taughtMaterials.title,
        gradeId: taughtMaterials.gradeId,
        subjectName: subjects.name,
      })
      .from(taughtMaterials)
      .innerJoin(subjects, eq(subjects.id, taughtMaterials.subjectId))
      .where(and(eq(taughtMaterials.id, taughtMaterialId), isNull(taughtMaterials.deletedAt)))
      .limit(1);
    return rows[0] ?? null;
  }

  /** Ids of the lessons (taught materials) this student has attempted the quiz of. */
  async attemptedLessonIds(studentId: string): Promise<Set<string>> {
    const rows = await db
      .selectDistinct({ id: quizAttempts.taughtMaterialId })
      .from(quizAttempts)
      .where(eq(quizAttempts.studentId, studentId));
    return new Set(rows.map((r) => r.id));
  }
}

export const notificationsRepository = new NotificationsRepository();
