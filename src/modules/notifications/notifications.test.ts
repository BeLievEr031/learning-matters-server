import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import type { Job } from 'bullmq';
import { createApp } from '../../app.js';
import { env } from '../../config/env.js';
import { NotificationsService } from './notifications.service.js';
import { notificationsRepository } from './notifications.repository.js';
import {
  computeBadges,
  computeStreak,
  localDay,
  ProgressService,
} from '../lessons/progress.service.js';
import { processLessonReadyJob, type LessonReadyJobData } from '../../jobs/push.queue.js';
import { sendExpoPush } from '../../lib/expo-push.js';
import { auditLogsRepository } from '../audit-logs/audit-logs.repository.js';
import type { Student } from '../../db/schema/students.js';
import type { LessonRow } from '../lessons/lessons.repository.js';

const userId = '11111111-1111-4111-a111-111111111111';
const student = {
  id: '22222222-2222-4222-a222-222222222222',
  gradeId: '33333333-3333-4333-a333-333333333333',
  status: 'active',
} as Student;

describe('streak and badges', () => {
  it('counts the current streak up to today, or up to yesterday before studying today', () => {
    const days = ['2026-12-25', '2026-12-27', '2026-12-28', '2026-12-29'];
    expect(computeStreak(days, '2026-12-29')).toEqual({ current: 3, longest: 3 });
    expect(computeStreak(days, '2026-12-30').current).toBe(3);
    expect(computeStreak(days, '2026-12-31').current).toBe(0);
    expect(computeStreak([], '2026-12-31')).toEqual({ current: 0, longest: 0 });
  });

  it('works out the local day from the UTC offset', () => {
    // 20:00 UTC on the 29th is already the 30th in India.
    expect(localDay(new Date('2026-12-29T20:00:00Z'), 330)).toBe('2026-12-30');
    expect(localDay(new Date('2026-12-29T20:00:00Z'), 0)).toBe('2026-12-29');
  });

  it('awards badges', () => {
    const earned = computeBadges({
      quizzesTaken: 2,
      bestQuizPercent: 100,
      longestStreak: 3,
      lessonsRead: 1,
      labsDone: 3,
    })
      .filter((b) => b.earned)
      .map((b) => b.id);
    expect(earned).toEqual(['first-quiz', 'full-marks', 'lab-explorer']);
  });
});

describe('ProgressService', () => {
  it('adds up subjects and weights the quiz average by quizzes taken', async () => {
    const repo = {
      bySubject: vi.fn().mockResolvedValue([
        {
          subjectId: 'm',
          subjectName: 'Maths',
          lessonsTotal: 4,
          lessonsRead: 2,
          quizzesTaken: 3,
          quizAvgPercent: 80,
          labsTotal: 0,
          labsDone: 0,
        },
        {
          subjectId: 'p',
          subjectName: 'Physics',
          lessonsTotal: 2,
          lessonsRead: 1,
          quizzesTaken: 1,
          quizAvgPercent: 40,
          labsTotal: 3,
          labsDone: 1,
        },
      ]),
      activeDays: vi.fn().mockResolvedValue(['2026-12-28', '2026-12-29']),
      quizTrend: vi
        .fn()
        .mockResolvedValue([
          { percent: 40, submittedAt: new Date('2026-12-28T10:00:00Z'), title: 'A' },
        ]),
      recentActivity: vi.fn().mockResolvedValue([]),
    };
    const service = new ProgressService(repo, {
      findByUserId: vi.fn().mockResolvedValue(student),
    } as never);

    const p = await service.get(userId, 330, new Date('2026-12-29T06:00:00Z'));
    expect(p.totals).toEqual({
      lessonsRead: 3,
      lessonsTotal: 6,
      quizzesTaken: 4,
      quizAvgPercent: 70,
      labsDone: 1,
      labsTotal: 3,
    });
    expect(p.streak).toMatchObject({ current: 2, today: '2026-12-29' });
    expect(p.quizTrend[0]?.submittedAt).toBe('2026-12-28T10:00:00.000Z');
  });
});

function lesson(overrides: Partial<LessonRow>): LessonRow {
  return {
    id: 'tm-1',
    topicId: 'fractions',
    title: 'Adding fractions',
    subjectId: 's',
    subjectName: 'Mathematics',
    chapterId: 'c',
    chapterNumber: 3,
    chapterTitle: 'Fractions',
    teacherName: null,
    createdAt: new Date('2026-12-28T10:00:00Z'),
    updatedAt: new Date('2026-12-28T10:00:00Z'),
    hasNotes: true,
    hasQuiz: true,
    readProgress: null,
    lastReadAt: null,
    ...overrides,
  };
}

describe('NotificationsService inbox', () => {
  const repo = { attemptedLessonIds: vi.fn(), upsertToken: vi.fn(), removeToken: vi.fn() };
  const lessonsRepo = { list: vi.fn() };
  const service = new NotificationsService(
    repo as never,
    lessonsRepo as never,
    {
      findByUserId: vi.fn().mockResolvedValue(student),
    } as never,
  );

  beforeEach(() => vi.clearAllMocks());

  it('lists new lessons and quizzes waiting, newest first', async () => {
    lessonsRepo.list.mockResolvedValue([
      lesson({}),
      lesson({
        id: 'tm-2',
        topicId: 'ohm',
        title: 'Ohm',
        readProgress: 100,
        lastReadAt: new Date('2026-12-29T09:00:00Z'),
      }),
      lesson({
        id: 'tm-3',
        topicId: 'done',
        readProgress: 100,
        lastReadAt: new Date('2026-12-27T09:00:00Z'),
      }),
    ]);
    repo.attemptedLessonIds.mockResolvedValue(new Set(['tm-3']));

    const { items, unreadCount } = await service.inbox(userId, new Date('2026-12-30T00:00:00Z'));
    expect(items.map((i) => i.id)).toEqual([
      'quiz-ohm',
      'lesson-fractions',
      'lesson-ohm',
      'lesson-done',
    ]);
    expect(unreadCount).toBe(2);
  });
});

describe('lesson-ready push job', () => {
  it('pushes to the grade and removes dead tokens', async () => {
    const repo = {
      lessonForPush: vi.fn().mockResolvedValue({
        topicId: 'fractions',
        title: 'Adding fractions',
        gradeId: student.gradeId,
        subjectName: 'Mathematics',
      }),
      tokensForGrade: vi.fn().mockResolvedValue(['ExpoPushToken[a]', 'ExpoPushToken[b]']),
      deleteTokens: vi.fn().mockResolvedValue(undefined),
    };
    const send = vi.fn().mockResolvedValue({ sent: 1, invalidTokens: ['ExpoPushToken[b]'] });
    const job = { id: 'j1', data: { taughtMaterialId: 'tm-1' } } as Job<LessonReadyJobData>;

    await processLessonReadyJob(job, repo as never, send);

    const messages = send.mock.calls[0]?.[0] as { to: string; title: string; data: unknown }[];
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({
      title: 'New notes: Adding fractions',
      data: { url: 'lm://lesson/fractions' },
    });
    expect(repo.deleteTokens).toHaveBeenCalledWith(['ExpoPushToken[b]']);
  });
});

describe('sendExpoPush', () => {
  const original = env.PUSH_ENABLED;
  afterEach(() => {
    (env as { PUSH_ENABLED: boolean }).PUSH_ENABLED = original;
  });

  it('does nothing while push is turned off', async () => {
    (env as { PUSH_ENABLED: boolean }).PUSH_ENABLED = false;
    const fetchImpl = vi.fn();
    await expect(
      sendExpoPush([{ to: 'ExpoPushToken[a]', title: 't', body: 'b' }], fetchImpl),
    ).resolves.toEqual({ sent: 0, invalidTokens: [] });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends in chunks of 100 and reports unregistered devices', async () => {
    (env as { PUSH_ENABLED: boolean }).PUSH_ENABLED = true;
    const messages = Array.from({ length: 150 }, (_, i) => ({
      to: `ExpoPushToken[${String(i)}]`,
      title: 't',
      body: 'b',
    }));
    const fetchImpl = vi.fn((_url: string, init: { body: string }) => {
      const batch = JSON.parse(init.body) as unknown[];
      const data = batch.map((_m, i) =>
        i === 0 ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' },
      );
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ data }) });
    });
    const result = await sendExpoPush(messages, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      sent: 148,
      invalidTokens: ['ExpoPushToken[0]', 'ExpoPushToken[100]'],
    });
  });
});

describe('device routes', () => {
  const app = createApp();
  const token = jwt.sign(
    { sub: userId, role: 'student', schoolId: 's', jti: 'j' },
    env.JWT_ACCESS_SECRET,
  );

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditLogsRepository, 'create').mockResolvedValue({} as never);
  });

  it('registers an Expo token and rejects anything else', async () => {
    const upsert = vi.spyOn(notificationsRepository, 'upsertToken').mockResolvedValue();
    const ok = await request(app)
      .post('/api/v1/students/me/devices')
      .set('Authorization', `Bearer ${token}`)
      .send({ token: 'ExponentPushToken[abc123]', platform: 'android' });
    expect(ok.status).toBe(204);
    expect(upsert).toHaveBeenCalledWith(userId, 'ExponentPushToken[abc123]', 'android');

    const bad = await request(app)
      .post('/api/v1/students/me/devices')
      .set('Authorization', `Bearer ${token}`)
      .send({ token: 'not-a-token', platform: 'android' });
    expect(bad.status).toBe(400);
  });
});
