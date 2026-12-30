import { ForbiddenError, NotFoundError } from '../../lib/app-error.js';
import { studentsRepository } from '../students/students.repository.js';
import { subjectsRepository } from '../subjects/subjects.repository.js';
import { lessonsRepository, type LessonRow } from './lessons.repository.js';
import { quizAttemptsRepository } from './quiz-attempts.repository.js';
import {
  readNotes,
  readQuiz,
  type LessonNotes,
} from '../taught-materials/taught-content.contract.js';
import type { LessonCalendarQuery, ListLessonsQuery, RecordReadInput } from './lessons.schemas.js';

/** A lesson in a list (no notes or quiz). */
export interface LessonSummary {
  topicId: string;
  title: string;
  subject: { id: string; name: string };
  chapter: { id: string; number: number; title: string };
  teacherName: string | null;
  taughtAt: string;
  hasNotes: boolean;
  hasQuiz: boolean;
  /** This student's reading, or null if they haven't opened it. */
  read: { progress: number; lastReadAt: string } | null;
  /** Taught in the last 3 days and not opened yet. */
  isNew: boolean;
}

export interface LessonDetail extends LessonSummary {
  notes: LessonNotes | null;
  /** Quiz summary only. Questions (without answers) come from the quiz endpoints. */
  quiz: {
    questionCount: number;
    totalMarks: number;
    /** This student's best score so far, or null before the first attempt. */
    best: { percent: number; attempts: number } | null;
  } | null;
  readMinutes: number;
}

const NEW_FOR_MS = 3 * 24 * 60 * 60 * 1000;
const WORDS_PER_MINUTE = 160;
const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC instant where the student's local `date` starts. */
function localDayStart(date: string, tzMinutes: number): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) - tzMinutes * 60_000);
}

function countWords(value: unknown): number {
  if (typeof value === 'string') return value.split(/\s+/).filter(Boolean).length;
  if (Array.isArray(value)) return value.reduce<number>((n, v) => n + countWords(v), 0);
  if (value && typeof value === 'object') {
    return Object.values(value).reduce<number>((n, v) => n + countWords(v), 0);
  }
  return 0;
}

function toSummary(row: LessonRow, now = Date.now()): LessonSummary {
  return {
    topicId: row.topicId,
    // An empty title falls back to the chapter title.
    title: row.title?.trim() ? row.title.trim() : row.chapterTitle,
    subject: { id: row.subjectId, name: row.subjectName },
    chapter: { id: row.chapterId, number: row.chapterNumber, title: row.chapterTitle },
    teacherName: row.teacherName,
    taughtAt: row.createdAt.toISOString(),
    hasNotes: row.hasNotes,
    hasQuiz: row.hasQuiz,
    read:
      row.readProgress !== null && row.lastReadAt !== null
        ? { progress: row.readProgress, lastReadAt: row.lastReadAt.toISOString() }
        : null,
    isNew: row.readProgress === null && now - row.createdAt.getTime() < NEW_FOR_MS,
  };
}

/** The logged-in user's active student record (id and grade), or 403. */
export async function resolveActiveStudent(
  studentsRepo: Pick<typeof studentsRepository, 'findByUserId'>,
  userId: string,
): Promise<{ studentId: string; gradeId: string }> {
  const student = await studentsRepo.findByUserId(userId);
  if (student?.status !== 'active') {
    throw new ForbiddenError('Forbidden: No active student profile for this account');
  }
  return { studentId: student.id, gradeId: student.gradeId };
}

/**
 * Lessons for the logged-in student: what their teachers taught in class, with
 * the AI notes (and a quiz summary). Always scoped to the student's own grade.
 */
export class LessonsService {
  constructor(
    private readonly repo = lessonsRepository,
    private readonly studentsRepo = studentsRepository,
    private readonly subjectsRepo = subjectsRepository,
    private readonly attemptsRepo = quizAttemptsRepository,
  ) {}

  private me(userId: string): Promise<{ studentId: string; gradeId: string }> {
    return resolveActiveStudent(this.studentsRepo, userId);
  }

  async list(userId: string, query: ListLessonsQuery): Promise<LessonSummary[]> {
    const { studentId, gradeId } = await this.me(userId);
    if (query.subjectId && !(await this.subjectsRepo.findGradeSubject(gradeId, query.subjectId))) {
      throw new ForbiddenError('Forbidden: This subject is not part of your grade');
    }
    const from = query.date ? localDayStart(query.date, query.tz) : undefined;
    const rows = await this.repo.list({
      gradeId,
      studentId,
      subjectId: query.subjectId,
      chapterId: query.chapterId,
      from,
      to: from ? new Date(from.getTime() + DAY_MS) : undefined,
      before: query.before ? new Date(query.before) : undefined,
      limit: query.limit,
    });
    const now = Date.now();
    return rows.map((r) => toSummary(r, now));
  }

  /** Local days in the range that have lessons (for the Home date strip). */
  async calendar(userId: string, query: LessonCalendarQuery): Promise<string[]> {
    const { gradeId } = await this.me(userId);
    const from = localDayStart(query.from, query.tz);
    const to = new Date(from.getTime() + query.days * DAY_MS);
    return this.repo.lessonDays(gradeId, from, to, query.tz);
  }

  async get(userId: string, topicId: string): Promise<LessonDetail> {
    const { studentId, gradeId } = await this.me(userId);
    const row = await this.repo.findForGrade(topicId, gradeId, studentId);
    if (!row) throw new NotFoundError('Lesson not found');
    const notes = readNotes(row.notes);
    const quiz = readQuiz(row.quiz);
    const words = notes?.format === 'structured' ? countWords(notes.data) : countWords(notes?.text);
    const best = quiz ? await this.attemptsRepo.bestFor(studentId, row.id) : null;
    return {
      ...toSummary(row),
      notes,
      quiz: quiz
        ? {
            questionCount: quiz.questions.length,
            totalMarks: quiz.totalMarks,
            best: best ? { percent: best.bestPercent, attempts: best.attempts } : null,
          }
        : null,
      readMinutes: Math.max(1, Math.round(words / WORDS_PER_MINUTE)),
    };
  }

  async recordRead(
    userId: string,
    topicId: string,
    input: RecordReadInput,
  ): Promise<{ progress: number; completed: boolean }> {
    const { studentId, gradeId } = await this.me(userId);
    const row = await this.repo.findForGrade(topicId, gradeId, studentId);
    if (!row) throw new NotFoundError('Lesson not found');
    const read = await this.repo.upsertRead(studentId, row.id, input.progress);
    return { progress: read.progress, completed: read.completedAt !== null };
  }
}

export const lessonsService = new LessonsService();
