import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { env } from '../../config/env.js';
import { gradeQuiz, isEmptyResponse } from './quiz-grading.js';
import { QuizService } from './quiz.service.js';
import { readQuiz, stableShuffle } from '../taught-materials/taught-content.contract.js';
import { studentsRepository } from '../students/students.repository.js';
import { lessonsRepository, type LessonDetailRow } from './lessons.repository.js';
import { quizAttemptsRepository } from './quiz-attempts.repository.js';
import { auditLogsRepository } from '../audit-logs/audit-logs.repository.js';
import type { Student } from '../../db/schema/students.js';
import type { QuizAttempt } from '../../db/schema/quiz-attempts.js';

/** One question of each automatically marked type, plus an open one. */
const rawQuiz = {
  questions: [
    {
      question_id: 'q1',
      type: 'mcq_single',
      marks: 1,
      question_text: 'What is 1/5 + 2/5?',
      content: {
        options: [
          { id: 'A', text: '3/10' },
          { id: 'B', text: '3/5' },
        ],
      },
      answer_key: { correct_option_id: 'B' },
      explanation: 'Add the numerators.',
    },
    {
      question_id: 'q2',
      type: 'true_false',
      marks: 1,
      question_text: 'You add the denominators.',
      answer_key: { correct_answer: false },
    },
    {
      question_id: 'q3',
      type: 'fill_blank',
      marks: 2,
      question_text: '1/2 + 1/3 = ___ and 1/4 + 1/4 = ___',
      answer_key: {
        blanks: [
          { id: 'b1', answer: '5/6' },
          { id: 'b2', answer: '1/2', accepted_variants: ['2/4'] },
        ],
      },
    },
    {
      question_id: 'q4',
      type: 'mcq_multi',
      marks: 2,
      question_text: 'Which equal 1/2?',
      content: {
        options: [
          { id: 'A', text: '2/4' },
          { id: 'B', text: '3/4' },
          { id: 'C', text: '4/8' },
        ],
      },
      answer_key: { correct_option_ids: ['A', 'C'] },
    },
    {
      question_id: 'q5',
      type: 'numerical',
      marks: 1,
      question_text: 'Speed in m/s for 100 m in 20 s?',
      content: { unit_expected: 'm/s' },
      answer_key: { correct_value: 5, unit: 'm/s', tolerance: { value: 0.1 } },
    },
    {
      question_id: 'q6',
      type: 'order_steps',
      marks: 1,
      question_text: 'Put the steps in order.',
      content: {
        items: [
          { id: 'S1', text: 'Find the LCM' },
          { id: 'S2', text: 'Rewrite fractions' },
          { id: 'S3', text: 'Add numerators' },
        ],
      },
      answer_key: { correct_order: ['S1', 'S2', 'S3'] },
    },
    {
      question_id: 'q7',
      type: 'short_answer',
      marks: 2,
      question_text: 'Why keep the denominator?',
      answer_key: {
        expected_answer: 'The size of the parts stays the same.',
        key_points: ['same parts'],
      },
    },
  ],
};

const quiz = readQuiz(rawQuiz);
if (!quiz) throw new Error('fixture quiz should parse');

describe('gradeQuiz', () => {
  it('marks every auto-graded type and leaves open answers unmarked', () => {
    const graded = gradeQuiz(quiz, {
      q1: { selected_option_id: 'B' },
      q2: { answer: true },
      q3: { blanks: { b1: ' 5/6 ', b2: '3/4' } },
      q4: { selected_option_ids: ['A'] },
      q5: { value: '5.05' },
      q6: { ordered_ids: ['S1', 'S2', 'S3'] },
      q7: { text: 'Because the parts are the same size.' },
    });

    expect(graded.results.map((r) => [r.questionId, r.status, r.marksAwarded])).toEqual([
      ['q1', 'correct', 1],
      ['q2', 'wrong', 0],
      ['q3', 'partial', 1],
      ['q4', 'partial', 1],
      ['q5', 'correct', 1],
      ['q6', 'correct', 1],
      ['q7', 'self_check', 0],
    ]);
    expect(graded.score).toBe(5);
    expect(graded.maxScore).toBe(8); // the open question doesn't count
    expect(graded.correctCount).toBe(3);
    expect(graded.questionCount).toBe(7);
  });

  it('accepts listed variants for blanks', () => {
    const graded = gradeQuiz(quiz, { q3: { blanks: { b1: '5/6', b2: '2/4' } } });
    expect(graded.results.find((r) => r.questionId === 'q3')?.status).toBe('correct');
  });

  it('counts missing answers as unanswered', () => {
    const graded = gradeQuiz(quiz, {});
    expect(graded.results.filter((r) => r.status === 'unanswered')).toHaveLength(6);
    expect(graded.score).toBe(0);
  });

  it('includes the correct answers and explanations for review', () => {
    const graded = gradeQuiz(quiz, {});
    const byId = Object.fromEntries(graded.results.map((r) => [r.questionId, r]));
    expect(byId.q1?.correct).toEqual({ optionIds: ['B'] });
    expect(byId.q1?.explanation).toBe('Add the numerators.');
    expect(byId.q2?.correct).toEqual({ boolean: false });
    expect(byId.q5?.correct).toEqual({ value: '5', unit: 'm/s' });
    expect(byId.q7?.correct).toEqual({
      text: 'The size of the parts stays the same.',
      keyPoints: ['same parts'],
    });
  });

  it('treats blank answers as empty', () => {
    expect(isEmptyResponse({ blanks: { b1: '  ' } })).toBe(true);
    expect(isEmptyResponse({ answer: false })).toBe(false);
  });
});

describe('quiz contract for students', () => {
  it('shuffles order steps the same way every time, and exposes blank ids not answers', () => {
    const q6 = quiz.questions.find((q) => q.questionId === 'q6');
    const again = readQuiz(rawQuiz)?.questions.find((q) => q.questionId === 'q6');
    expect(q6?.items.map((i) => i.id)).toEqual(again?.items.map((i) => i.id));
    expect(new Set(q6?.items.map((i) => i.id))).toEqual(new Set(['S1', 'S2', 'S3']));
    expect(quiz.questions.find((q) => q.questionId === 'q3')?.blankIds).toEqual(['b1', 'b2']);
    expect(quiz.questions.find((q) => q.questionId === 'q7')?.autoGraded).toBe(false);
  });

  it('stableShuffle keeps all items', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    expect([...stableShuffle(items, 'seed')].sort()).toEqual(items);
  });
});

const studentUserId = '11111111-1111-4111-a111-111111111111';
const student = {
  id: '22222222-2222-4222-a222-222222222222',
  gradeId: '33333333-3333-4333-a333-333333333333',
  status: 'active',
} as Student;
const clientAttemptId = '44444444-4444-4444-a444-444444444444';

function lessonRow(overrides: Partial<LessonDetailRow> = {}): LessonDetailRow {
  return {
    id: '55555555-5555-4555-a555-555555555555',
    topicId: 'fractions',
    title: 'Adding fractions',
    subjectId: 's',
    subjectName: 'Mathematics',
    chapterId: 'c',
    chapterNumber: 3,
    chapterTitle: 'Fractions',
    teacherName: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    hasNotes: true,
    hasQuiz: true,
    readProgress: null,
    lastReadAt: null,
    notes: null,
    quiz: rawQuiz,
    ...overrides,
  };
}

describe('QuizService', () => {
  const lessonsRepo = { findForGrade: vi.fn() };
  const attemptsRepo = {
    bestFor: vi.fn(),
    findByClientId: vi.fn(),
    create: vi.fn(),
    findForStudent: vi.fn(),
    list: vi.fn(),
  };
  const studentsRepo = { findByUserId: vi.fn() };
  const service = new QuizService(lessonsRepo as never, attemptsRepo, studentsRepo as never);

  beforeEach(() => {
    vi.clearAllMocks();
    studentsRepo.findByUserId.mockResolvedValue(student);
    lessonsRepo.findForGrade.mockResolvedValue(lessonRow());
    attemptsRepo.bestFor.mockResolvedValue(null);
  });

  it('returns questions without any answers', async () => {
    const result = await service.getQuiz(studentUserId, 'fractions');
    expect(result.questionCount).toBe(7);
    expect(result.maxScore).toBe(8);
    const json = JSON.stringify(result);
    for (const secret of [
      'correct_option_id',
      'answer_key',
      'Add the numerators',
      '5/6',
      'expected_answer',
    ]) {
      expect(json).not.toContain(secret);
    }
  });

  it('404s when the lesson has no quiz', async () => {
    lessonsRepo.findForGrade.mockResolvedValue(lessonRow({ quiz: null }));
    await expect(service.getQuiz(studentUserId, 'fractions')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('grades and stores an attempt with a snapshot of the questions', async () => {
    attemptsRepo.findByClientId.mockResolvedValue(null);
    attemptsRepo.create.mockImplementation((data: Partial<QuizAttempt>) =>
      Promise.resolve({ ...data, id: 'attempt-1', submittedAt: new Date() }),
    );

    const result = await service.submit(studentUserId, 'fractions', {
      clientAttemptId,
      answers: { q1: { selected_option_id: 'B' } },
      durationSec: 95,
    });

    const stored = attemptsRepo.create.mock.calls[0]?.[0] as {
      results: { questions: unknown[] };
      score: number;
      maxScore: number;
    };
    expect(stored.score).toBe(1);
    expect(stored.maxScore).toBe(8);
    expect(stored.results.questions).toHaveLength(7);
    expect(result).toMatchObject({ attemptId: 'attempt-1', percent: 13, correctCount: 1 });
  });

  it('returns the stored attempt when the same submission is sent again', async () => {
    attemptsRepo.findByClientId.mockResolvedValue({
      id: 'attempt-1',
      score: 1,
      maxScore: 8,
      correctCount: 1,
      questionCount: 7,
      durationSec: 95,
      submittedAt: new Date(),
      answers: {},
      results: { questions: [], results: [] },
    });
    const result = await service.submit(studentUserId, 'fractions', {
      clientAttemptId,
      answers: {},
    });
    expect(result.attemptId).toBe('attempt-1');
    expect(attemptsRepo.create).not.toHaveBeenCalled();
  });
});

describe('quiz routes', () => {
  const app = createApp();
  const token = jwt.sign(
    { sub: studentUserId, role: 'student', schoolId: 'school', jti: 'stu' },
    env.JWT_ACCESS_SECRET,
  );

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditLogsRepository, 'create').mockResolvedValue({} as never);
    vi.spyOn(studentsRepository, 'findByUserId').mockResolvedValue(student);
    vi.spyOn(lessonsRepository, 'findForGrade').mockResolvedValue(lessonRow());
    vi.spyOn(quizAttemptsRepository, 'bestFor').mockResolvedValue(null);
  });

  it('serves the quiz to a student', async () => {
    const res = await request(app)
      .get('/api/v1/students/me/lessons/fractions/quiz')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect((res.body as { data: { questions: unknown[] } }).data.questions).toHaveLength(7);
  });

  it('rejects a submission without a UUID attempt id', async () => {
    const res = await request(app)
      .post('/api/v1/students/me/lessons/fractions/quiz/attempts')
      .set('Authorization', `Bearer ${token}`)
      .send({ clientAttemptId: 'nope', answers: {} });
    expect(res.status).toBe(400);
  });

  it('accepts a valid submission (201)', async () => {
    vi.spyOn(quizAttemptsRepository, 'findByClientId').mockResolvedValue(null);
    vi.spyOn(quizAttemptsRepository, 'create').mockImplementation((data) =>
      Promise.resolve({ ...data, id: 'attempt-9', submittedAt: new Date() } as QuizAttempt),
    );
    const res = await request(app)
      .post('/api/v1/students/me/lessons/fractions/quiz/attempts')
      .set('Authorization', `Bearer ${token}`)
      .send({ clientAttemptId, answers: { q2: { answer: false } } });
    expect(res.status).toBe(201);
    expect((res.body as { data: { score: number } }).data.score).toBe(1);
  });
});
