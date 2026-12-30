import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/pool.js';
import { taughtMaterials } from '../../db/schema/taught-materials.js';
import { lessonReads } from '../../db/schema/lesson-reads.js';
import { quizAttempts } from '../../db/schema/quiz-attempts.js';
import { labAttempts } from '../../db/schema/lab-attempts.js';
import { labPracticals, labPracticalGrades } from '../../db/schema/lab-practicals.js';
import { subjects, gradeSubjects } from '../../db/schema/subjects.js';

export interface SubjectProgressRow {
  subjectId: string;
  subjectName: string;
  lessonsTotal: number;
  lessonsRead: number;
  quizzesTaken: number;
  quizAvgPercent: number | null;
  labsTotal: number;
  labsDone: number;
}

export interface ActivityRow {
  kind: 'read' | 'quiz' | 'lab';
  title: string;
  subjectName: string;
  at: Date;
  /** read: progress %, quiz: score %, lab: score. */
  value: number;
  topicId: string | null;
  refId: string;
}

/** Read-only aggregates for the student's Progress tab (S20). */
export class ProgressRepository {
  /** Per subject of the grade: lessons, reading, quiz average and labs. */
  async bySubject(studentId: string, gradeId: string): Promise<SubjectProgressRow[]> {
    const rows = await db
      .select({
        subjectId: subjects.id,
        subjectName: subjects.name,
        lessonsTotal: sql<number>`(
          select count(*) from ${taughtMaterials} tm
          where tm.subject_id = ${subjects.id} and tm.grade_id = ${gradeId}
            and tm.deleted_at is null and tm.notes is not null)`.mapWith(Number),
        lessonsRead: sql<number>`(
          select count(*) from ${lessonReads} lr
          join ${taughtMaterials} tm on tm.id = lr.taught_material_id
          where lr.student_id = ${studentId} and tm.subject_id = ${subjects.id}
            and lr.completed_at is not null)`.mapWith(Number),
        quizzesTaken: sql<number>`(
          select count(*) from ${quizAttempts} qa
          join ${taughtMaterials} tm on tm.id = qa.taught_material_id
          where qa.student_id = ${studentId} and tm.subject_id = ${subjects.id})`.mapWith(Number),
        // Postgres returns round() of a numeric as a string.
        quizAvgPercent: sql<string | null>`(
          select round(avg(qa.score / nullif(qa.max_score, 0)) * 100) from ${quizAttempts} qa
          join ${taughtMaterials} tm on tm.id = qa.taught_material_id
          where qa.student_id = ${studentId} and tm.subject_id = ${subjects.id})`,
        labsTotal: sql<number>`(
          select count(*) from ${labPracticals} lp
          join ${labPracticalGrades} lpg on lpg.practical_id = lp.id
          where lp.subject_id = ${subjects.id} and lpg.grade_id = ${gradeId}
            and lp.status = 'published' and lp.deleted_at is null)`.mapWith(Number),
        labsDone: sql<number>`(
          select count(distinct la.practical_id) from ${labAttempts} la
          join ${labPracticals} lp on lp.id = la.practical_id
          where la.student_id = ${studentId} and lp.subject_id = ${subjects.id}
            and la.completed)`.mapWith(Number),
      })
      .from(gradeSubjects)
      .innerJoin(subjects, eq(subjects.id, gradeSubjects.subjectId))
      .where(and(eq(gradeSubjects.gradeId, gradeId), isNull(subjects.deletedAt)))
      .orderBy(subjects.name);
    return rows.map((r) => ({
      ...r,
      quizAvgPercent: r.quizAvgPercent === null ? null : Number(r.quizAvgPercent),
    }));
  }

  /**
   * Local days (YYYY-MM-DD) with any learning activity since `from`: opening notes,
   * finishing them, submitting a quiz or a lab run.
   */
  async activeDays(studentId: string, from: Date, tzMinutes: number): Promise<string[]> {
    const day = (col: string) =>
      `to_char((${col} at time zone 'UTC') + make_interval(mins => ${String(Math.trunc(tzMinutes))}), 'YYYY-MM-DD')`;
    const result = await db.execute<{ day: string }>(sql`
      select distinct d.day from (
        select ${sql.raw(day('first_read_at'))} as day from lesson_reads
          where student_id = ${studentId} and first_read_at >= ${from}
        union select ${sql.raw(day('last_read_at'))} from lesson_reads
          where student_id = ${studentId} and last_read_at >= ${from}
        union select ${sql.raw(day('submitted_at'))} from quiz_attempts
          where student_id = ${studentId} and submitted_at >= ${from}
        union select ${sql.raw(day('submitted_at'))} from lab_attempts
          where student_id = ${studentId} and submitted_at >= ${from}
      ) d order by d.day`);
    return result.rows.map((r) => r.day);
  }

  /** Quiz scores in time order (oldest first), for the trend chart. */
  async quizTrend(studentId: string, limit: number) {
    const rows = await db
      .select({
        percent:
          sql<number>`round(${quizAttempts.score} / nullif(${quizAttempts.maxScore}, 0) * 100)`.mapWith(
            Number,
          ),
        submittedAt: quizAttempts.submittedAt,
        title: taughtMaterials.title,
      })
      .from(quizAttempts)
      .innerJoin(taughtMaterials, eq(taughtMaterials.id, quizAttempts.taughtMaterialId))
      .where(eq(quizAttempts.studentId, studentId))
      .orderBy(desc(quizAttempts.submittedAt))
      .limit(limit);
    return rows.reverse();
  }

  /** Latest reads, quizzes and lab runs, newest first. */
  async recentActivity(studentId: string, limit: number): Promise<ActivityRow[]> {
    const result = await db.execute<{
      kind: ActivityRow['kind'];
      title: string | null;
      subject_name: string;
      at: Date | string;
      value: number | string | null;
      topic_id: string | null;
      ref_id: string;
    }>(sql`
      select * from (
        select 'read' as kind, tm.title, s.name as subject_name, lr.last_read_at as at,
               lr.progress as value, tm.topic_id, tm.id::text as ref_id
          from lesson_reads lr
          join taught_materials tm on tm.id = lr.taught_material_id
          join subjects s on s.id = tm.subject_id
          where lr.student_id = ${studentId}
        union all
        select 'quiz', tm.title, s.name, qa.submitted_at,
               round(qa.score / nullif(qa.max_score, 0) * 100), tm.topic_id, qa.id::text
          from quiz_attempts qa
          join taught_materials tm on tm.id = qa.taught_material_id
          join subjects s on s.id = tm.subject_id
          where qa.student_id = ${studentId}
        union all
        select 'lab', lp.title, s.name, la.submitted_at, la.score, null, lp.id::text
          from lab_attempts la
          join lab_practicals lp on lp.id = la.practical_id
          join subjects s on s.id = lp.subject_id
          where la.student_id = ${studentId}
      ) a order by a.at desc limit ${limit}`);
    return result.rows.map((r) => ({
      kind: r.kind,
      title: r.title ?? 'Lesson',
      subjectName: r.subject_name,
      at: new Date(r.at),
      value: Number(r.value ?? 0),
      topicId: r.topic_id,
      refId: r.ref_id,
    }));
  }
}

export const progressRepository = new ProgressRepository();
