import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { env } from '../../config/env.js';
import { LessonsService } from './lessons.service.js';
import { lessonsRepository, type LessonDetailRow } from './lessons.repository.js';
import { studentsRepository } from '../students/students.repository.js';
import { auditLogsRepository } from '../audit-logs/audit-logs.repository.js';
import type { Student } from '../../db/schema/students.js';

const studentUserId = '11111111-1111-4111-a111-111111111111';
const gradeId = '22222222-2222-4222-a222-222222222222';
const subjectId = '33333333-3333-4333-a333-333333333333';
const chapterId = '44444444-4444-4444-a444-444444444444';
const studentId = '55555555-5555-4555-a555-555555555555';

const student = { id: studentId, gradeId, userId: studentUserId, status: 'active' } as Student;

const taughtAt = new Date('2026-12-28T04:30:00Z'); // 10:00 in India

function row(overrides: Partial<LessonDetailRow> = {}): LessonDetailRow {
  return {
    id: '66666666-6666-4666-a666-666666666666',
    topicId: 'fractions-2026-12-28-ab12',
    title: 'Adding fractions',
    subjectId,
    subjectName: 'Mathematics',
    chapterId,
    chapterNumber: 3,
    chapterTitle: 'Fractions',
    teacherName: 'Mrs. Sharma',
    createdAt: taughtAt,
    updatedAt: taughtAt,
    hasNotes: true,
    hasQuiz: true,
    readProgress: null,
    lastReadAt: null,
    notes: {
      header: { title: 'Adding fractions' },
      concepts: [{ title: 'Like denominators', simple_explanation: 'Add the tops.' }],
    },
    quiz: {
      questions: [
        {
          type: 'true_false',
          question_text: 'Add denominators?',
          answer_key: { correct_answer: false },
        },
        { type: 'fill_blank', marks: 2, question_text: '1/2 + 1/3 = ___' },
      ],
    },
    ...overrides,
  };
}

describe('LessonsService', () => {
  const repo = {
    list: vi.fn(),
    findForGrade: vi.fn(),
    lessonDays: vi.fn(),
    upsertRead: vi.fn(),
  };
  const studentsRepo = { findByUserId: vi.fn() };
  const subjectsRepo = { findGradeSubject: vi.fn() };
  const attemptsRepo = { bestFor: vi.fn() };
  const service = new LessonsService(
    repo,
    studentsRepo as never,
    subjectsRepo as never,
    attemptsRepo as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    studentsRepo.findByUserId.mockResolvedValue(student);
    attemptsRepo.bestFor.mockResolvedValue(null);
  });

  it('lists lessons of a local day using the student time zone', async () => {
    repo.list.mockResolvedValue([row()]);
    const result = await service.list(studentUserId, { date: '2026-12-28', tz: 330, limit: 20 });

    const filters = repo.list.mock.calls[0]?.[0] as { from: Date; to: Date; gradeId: string };
    expect(filters.gradeId).toBe(gradeId);
    expect(filters.from.toISOString()).toBe('2026-12-27T18:30:00.000Z');
    expect(filters.to.toISOString()).toBe('2026-12-28T18:30:00.000Z');
    expect(result[0]).toMatchObject({
      topicId: 'fractions-2026-12-28-ab12',
      subject: { name: 'Mathematics' },
      chapter: { number: 3 },
      read: null,
    });
  });

  it('rejects a subject outside the student grade', async () => {
    subjectsRepo.findGradeSubject.mockResolvedValue(null);
    await expect(
      service.list(studentUserId, { subjectId, tz: 0, limit: 20 }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('blocks users with no active student profile', async () => {
    studentsRepo.findByUserId.mockResolvedValue(null);
    await expect(service.list(studentUserId, { tz: 0, limit: 20 })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('returns notes and a quiz summary, never quiz answers', async () => {
    repo.findForGrade.mockResolvedValue(row());
    const lesson = await service.get(studentUserId, 'fractions-2026-12-28-ab12');

    expect(lesson.notes?.format).toBe('structured');
    expect(lesson.quiz).toEqual({ questionCount: 2, totalMarks: 3, best: null });
    expect(lesson.readMinutes).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(lesson)).not.toContain('correct_answer');
    expect(repo.findForGrade).toHaveBeenCalledWith('fractions-2026-12-28-ab12', gradeId, studentId);
  });

  it('falls back to the chapter title when the lesson has none', async () => {
    repo.findForGrade.mockResolvedValue(row({ title: '  ' }));
    expect((await service.get(studentUserId, 'x')).title).toBe('Fractions');
  });

  it('404s for a lesson of another grade', async () => {
    repo.findForGrade.mockResolvedValue(null);
    await expect(service.get(studentUserId, 'other')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('records reading progress', async () => {
    repo.findForGrade.mockResolvedValue(row());
    repo.upsertRead.mockResolvedValue({ progress: 100, completedAt: new Date() });
    await expect(service.recordRead(studentUserId, 'x', { progress: 100 })).resolves.toEqual({
      progress: 100,
      completed: true,
    });
    expect(repo.upsertRead).toHaveBeenCalledWith(studentId, row().id, 100);
  });

  it('builds the calendar range in the student time zone', async () => {
    repo.lessonDays.mockResolvedValue(['2026-12-28']);
    await service.calendar(studentUserId, { from: '2026-12-22', days: 7, tz: 330 });
    const [, from, to, tz] = repo.lessonDays.mock.calls[0] as [string, Date, Date, number];
    expect(from.toISOString()).toBe('2026-12-21T18:30:00.000Z');
    expect(to.toISOString()).toBe('2026-12-28T18:30:00.000Z');
    expect(tz).toBe(330);
  });
});

describe('/api/v1/students/me/lessons', () => {
  const app = createApp();
  const sign = (role: string) =>
    jwt.sign(
      { sub: studentUserId, role, schoolId: 'school', jti: `${role}-jti` },
      env.JWT_ACCESS_SECRET,
    );

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditLogsRepository, 'create').mockResolvedValue({} as never);
    vi.spyOn(studentsRepository, 'findByUserId').mockResolvedValue(student);
  });

  it('lists lessons for a student', async () => {
    vi.spyOn(lessonsRepository, 'list').mockResolvedValue([row()]);
    const res = await request(app)
      .get('/api/v1/students/me/lessons?date=2026-12-28&tz=330')
      .set('Authorization', `Bearer ${sign('student')}`);
    expect(res.status).toBe(200);
    expect((res.body as { data: unknown[] }).data).toHaveLength(1);
  });

  it('serves the calendar route instead of treating it as a topic id', async () => {
    vi.spyOn(lessonsRepository, 'lessonDays').mockResolvedValue(['2026-12-28']);
    const res = await request(app)
      .get('/api/v1/students/me/lessons/calendar?from=2026-12-22')
      .set('Authorization', `Bearer ${sign('student')}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: ['2026-12-28'] });
  });

  it('rejects staff and bad input', async () => {
    const teacher = await request(app)
      .get('/api/v1/students/me/lessons')
      .set('Authorization', `Bearer ${sign('teacher')}`);
    expect(teacher.status).toBe(403);

    const badDate = await request(app)
      .get('/api/v1/students/me/lessons?date=28-12-2026')
      .set('Authorization', `Bearer ${sign('student')}`);
    expect(badDate.status).toBe(400);

    const badProgress = await request(app)
      .post('/api/v1/students/me/lessons/abc/read')
      .send({ progress: 150 })
      .set('Authorization', `Bearer ${sign('student')}`);
    expect(badProgress.status).toBe(400);
  });
});
