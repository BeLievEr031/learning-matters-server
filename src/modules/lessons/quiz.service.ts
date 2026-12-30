import { NotFoundError } from '../../lib/app-error.js';
import { studentsRepository } from '../students/students.repository.js';
import { lessonsRepository } from './lessons.repository.js';
import { quizAttemptsRepository, type AttemptListRow } from './quiz-attempts.repository.js';
import { resolveActiveStudent } from './lessons.service.js';
import { gradeQuiz, type QuestionResult, type QuizResponse } from './quiz-grading.js';
import {
  readQuiz,
  toPublicQuestions,
  type PublicQuizQuestion,
} from '../taught-materials/taught-content.contract.js';
import type { QuizAttempt } from '../../db/schema/quiz-attempts.js';
import type { ListAttemptsQuery, SubmitQuizInput } from './lessons.schemas.js';

/** A lesson quiz as the student takes it: questions without answers. */
export interface StudentQuiz {
  topicId: string;
  title: string;
  subjectName: string;
  questions: PublicQuizQuestion[];
  questionCount: number;
  /** Marks of the automatically marked questions (the score is out of this). */
  maxScore: number;
  best: { percent: number; attempts: number } | null;
}

/** A graded attempt, with the questions it was graded against (for review). */
export interface AttemptResult {
  attemptId: string;
  topicId: string;
  score: number;
  maxScore: number;
  percent: number;
  correctCount: number;
  questionCount: number;
  durationSec: number | null;
  submittedAt: string;
  questions: PublicQuizQuestion[];
  results: QuestionResult[];
  answers: Record<string, QuizResponse>;
}

export interface AttemptSummary {
  attemptId: string;
  topicId: string;
  lessonTitle: string;
  subject: { id: string; name: string };
  score: number;
  maxScore: number;
  percent: number;
  correctCount: number;
  questionCount: number;
  durationSec: number | null;
  submittedAt: string;
}

/** What is stored in quiz_attempts.results. */
interface StoredResults {
  questions: PublicQuizQuestion[];
  results: QuestionResult[];
}

const percentOf = (score: number, max: number) => (max > 0 ? Math.round((score / max) * 100) : 0);

function toAttemptResult(attempt: QuizAttempt, topicId: string): AttemptResult {
  const stored = attempt.results as StoredResults;
  return {
    attemptId: attempt.id,
    topicId,
    score: attempt.score,
    maxScore: attempt.maxScore,
    percent: percentOf(attempt.score, attempt.maxScore),
    correctCount: attempt.correctCount,
    questionCount: attempt.questionCount,
    durationSec: attempt.durationSec,
    submittedAt: attempt.submittedAt.toISOString(),
    questions: stored.questions,
    results: stored.results,
    answers: attempt.answers as Record<string, QuizResponse>,
  };
}

function toSummary(row: AttemptListRow): AttemptSummary {
  return {
    attemptId: row.id,
    topicId: row.topicId,
    lessonTitle: row.lessonTitle ?? 'Lesson quiz',
    subject: { id: row.subjectId, name: row.subjectName },
    score: row.score,
    maxScore: row.maxScore,
    percent: percentOf(row.score, row.maxScore),
    correctCount: row.correctCount,
    questionCount: row.questionCount,
    durationSec: row.durationSec,
    submittedAt: row.submittedAt.toISOString(),
  };
}

/**
 * Lesson quizzes for students. Answers never leave the server before a submission;
 * grading uses the assessment grader, so every question type is marked the same way.
 */
export class QuizService {
  constructor(
    private readonly lessonsRepo = lessonsRepository,
    private readonly attemptsRepo = quizAttemptsRepository,
    private readonly studentsRepo = studentsRepository,
  ) {}

  private async lessonQuiz(userId: string, topicId: string) {
    const { studentId, gradeId } = await resolveActiveStudent(this.studentsRepo, userId);
    const lesson = await this.lessonsRepo.findForGrade(topicId, gradeId, studentId);
    if (!lesson) throw new NotFoundError('Lesson not found');
    const quiz = readQuiz(lesson.quiz);
    if (!quiz) throw new NotFoundError('This lesson has no quiz yet');
    return { studentId, lesson, quiz };
  }

  async getQuiz(userId: string, topicId: string): Promise<StudentQuiz> {
    const { studentId, lesson, quiz } = await this.lessonQuiz(userId, topicId);
    const best = await this.attemptsRepo.bestFor(studentId, lesson.id);
    return {
      topicId,
      title: lesson.title?.trim() ? lesson.title.trim() : lesson.chapterTitle,
      subjectName: lesson.subjectName,
      questions: toPublicQuestions(quiz),
      questionCount: quiz.questions.length,
      maxScore: quiz.questions.filter((q) => q.autoGraded).reduce((n, q) => n + q.marks, 0),
      best: best ? { percent: best.bestPercent, attempts: best.attempts } : null,
    };
  }

  async submit(userId: string, topicId: string, input: SubmitQuizInput): Promise<AttemptResult> {
    const { studentId, lesson, quiz } = await this.lessonQuiz(userId, topicId);

    // A retried submission (e.g. sent again after a dropped connection) returns the first one.
    const existing = await this.attemptsRepo.findByClientId(studentId, input.clientAttemptId);
    if (existing) return toAttemptResult(existing, topicId);

    const answers = input.answers as Record<string, QuizResponse>;
    const graded = gradeQuiz(quiz, answers);
    const stored: StoredResults = { questions: toPublicQuestions(quiz), results: graded.results };
    const attempt = await this.attemptsRepo.create({
      studentId,
      taughtMaterialId: lesson.id,
      clientAttemptId: input.clientAttemptId,
      answers,
      results: stored,
      score: graded.score,
      maxScore: graded.maxScore,
      correctCount: graded.correctCount,
      questionCount: graded.questionCount,
      durationSec: input.durationSec ?? null,
      startedAt: input.startedAt ? new Date(input.startedAt) : null,
    });
    return toAttemptResult(attempt, topicId);
  }

  async getAttempt(userId: string, attemptId: string): Promise<AttemptResult> {
    const { studentId } = await resolveActiveStudent(this.studentsRepo, userId);
    const found = await this.attemptsRepo.findForStudent(attemptId, studentId);
    if (!found) throw new NotFoundError('Quiz attempt not found');
    return toAttemptResult(found.attempt, found.topicId);
  }

  async list(userId: string, query: ListAttemptsQuery): Promise<AttemptSummary[]> {
    const { studentId } = await resolveActiveStudent(this.studentsRepo, userId);
    const rows = await this.attemptsRepo.list(studentId, query.limit, query.topicId);
    return rows.map(toSummary);
  }
}

export const quizService = new QuizService();
