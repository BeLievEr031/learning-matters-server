import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { env } from '../../config/env.js';
import { LabAttemptsService } from './lab-attempts.service.js';
import { NotFoundError } from '../../lib/app-error.js';
import { auditLogsRepository } from '../audit-logs/audit-logs.repository.js';
import type { Student } from '../../db/schema/students.js';
import type { LabAttempt } from '../../db/schema/lab-attempts.js';

const userId = '11111111-1111-4111-a111-111111111111';
const practicalId = '22222222-2222-4222-a222-222222222222';
const clientAttemptId = '33333333-3333-4333-a333-333333333333';
const student = { id: '44444444-4444-4444-a444-444444444444', status: 'active' } as Student;

const input = {
  clientAttemptId,
  score: 87,
  completed: true,
  completedSteps: 9,
  totalSteps: 9,
  mistakes: 1,
  hintsUsed: 1,
  durationMs: 241_400,
  summary: { conclusion: 'Starch is present.' },
};

function attempt(overrides: Partial<LabAttempt> = {}): LabAttempt {
  return {
    id: 'attempt-1',
    studentId: student.id,
    practicalId,
    clientAttemptId,
    score: 87,
    completed: true,
    completedSteps: 9,
    totalSteps: 9,
    mistakes: 1,
    hintsUsed: 1,
    durationSec: 241,
    summary: null,
    submittedAt: new Date('2026-12-29T10:00:00Z'),
    ...overrides,
  };
}

describe('LabAttemptsService', () => {
  const repo = {
    findByClientId: vi.fn(),
    create: vi.fn(),
    list: vi.fn(),
    bestByPractical: vi.fn(),
  };
  const practicals = { getMyPractical: vi.fn() };
  const studentsRepo = { findByUserId: vi.fn() };
  const service = new LabAttemptsService(repo, practicals, studentsRepo as never);

  beforeEach(() => {
    vi.clearAllMocks();
    studentsRepo.findByUserId.mockResolvedValue(student);
    practicals.getMyPractical.mockResolvedValue({ id: practicalId });
    repo.findByClientId.mockResolvedValue(null);
  });

  it('stores a run of a practical shared with the student grade', async () => {
    repo.create.mockImplementation((data: Partial<LabAttempt>) =>
      Promise.resolve(attempt({ ...data, id: 'attempt-1' })),
    );
    const result = await service.submit(userId, practicalId, input);
    expect(practicals.getMyPractical).toHaveBeenCalledWith(userId, practicalId);
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ studentId: student.id, durationSec: 241, score: 87 }),
    );
    expect(result).toMatchObject({ attemptId: 'attempt-1', score: 87, durationSec: 241 });
  });

  it('refuses practicals the student cannot see', async () => {
    practicals.getMyPractical.mockRejectedValue(new NotFoundError('Practical not found'));
    await expect(service.submit(userId, practicalId, input)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('rejects more completed steps than the practical has', async () => {
    await expect(
      service.submit(userId, practicalId, { ...input, completedSteps: 10 }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('returns the stored run when the same upload is sent again', async () => {
    repo.findByClientId.mockResolvedValue(attempt());
    const result = await service.submit(userId, practicalId, input);
    expect(result.attemptId).toBe('attempt-1');
    expect(repo.create).not.toHaveBeenCalled();
  });
});

describe('lab attempt routes', () => {
  const app = createApp();
  const token = jwt.sign(
    { sub: userId, role: 'student', schoolId: 's', jti: 'j' },
    env.JWT_ACCESS_SECRET,
  );
  const teacherToken = jwt.sign(
    { sub: userId, role: 'teacher', schoolId: 's', jti: 't' },
    env.JWT_ACCESS_SECRET,
  );

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditLogsRepository, 'create').mockResolvedValue({} as never);
  });

  it('validates the run', async () => {
    const res = await request(app)
      .post(`/api/v1/students/me/lab-practicals/${practicalId}/attempts`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...input, score: 140 });
    expect(res.status).toBe(400);
  });

  it('is for students only', async () => {
    const res = await request(app)
      .get('/api/v1/students/me/lab-attempts')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(res.status).toBe(403);
  });
});
