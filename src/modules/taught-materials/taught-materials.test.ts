import { describe, it, expect, vi, beforeEach, type MockInstance } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { env } from '../../config/env.js';
import { auditLogsRepository } from '../audit-logs/audit-logs.repository.js';
import { taughtMaterialsService } from './taught-materials.service.js';
import type { TaughtMaterial } from '../../db/schema/taught-materials.js';
import { NotFoundError } from '../../lib/app-error.js';

const ids = {
  school: '11111111-1111-4111-a111-111111111111',
  grade: '33333333-3333-4333-a333-333333333333',
  subject: '44444444-4444-4444-a444-444444444444',
  chapter: '55555555-5555-4555-a555-555555555555',
  user: '66666666-6666-4666-a666-666666666666',
};

const token = (role: string, schoolId: string | null) =>
  jwt.sign({ sub: ids.user, role, schoolId, jti: `${role}-jti` }, env.JWT_ACCESS_SECRET);

/** Keys the AI service may use (two while rotating). */
const SERVICE_KEY = 'ai-service-key-0123456789abcdef0123456789abcdef';
const OLD_SERVICE_KEY = 'old-ai-service-key-0123456789abcdef0123456789';
const setServiceKeys = (keys: string[]) => {
  (env as { AI_SERVICE_API_KEYS: string[] }).AI_SERVICE_API_KEYS = keys;
};

const teacher = token('teacher', ids.school);
const classTeacher = token('class_teacher', ids.school);
const superAdmin = token('super_admin', null);

const row: TaughtMaterial = {
  id: '88888888-8888-4888-a888-888888888888',
  topicId: 'phy-10-ohms-law',
  schoolId: ids.school,
  gradeId: ids.grade,
  subjectId: ids.subject,
  chapterId: ids.chapter,
  title: "Ohm's law",
  taughtMaterial: 'Ohm’s law',
  notes: null,
  quiz: null,
  createdBy: ids.user,
  createdAt: new Date('2026-12-27T10:00:00Z'),
  updatedAt: new Date('2026-12-27T10:00:00Z'),
  deletedAt: null,
};

const body = (over: Record<string, unknown> = {}) => ({
  topicId: 'phy-10-ohms-law',
  gradeId: ids.grade,
  subjectId: ids.subject,
  chapterId: ids.chapter,
  taughtMaterial: 'Ohm’s law',
  ...over,
});

describe('Taught materials API', () => {
  let auditCreate: MockInstance<(typeof auditLogsRepository)['create']>;

  beforeEach(() => {
    vi.restoreAllMocks();
    setServiceKeys([SERVICE_KEY, OLD_SERVICE_KEY]);
    auditCreate = vi.spyOn(auditLogsRepository, 'create').mockResolvedValue({} as never);
  });

  describe('POST /api/v1/taught-materials', () => {
    it('saves material for a teacher (201)', async () => {
      const create = vi.spyOn(taughtMaterialsService, 'create').mockResolvedValue(row);
      const res = await request(createApp())
        .post('/api/v1/taught-materials')
        .set('Authorization', `Bearer ${teacher}`)
        .send(body());
      expect(res.status).toBe(201);
      expect(res.body.data.topicId).toBe('phy-10-ohms-law');
      expect(create).toHaveBeenCalledWith(body(), {
        userId: ids.user,
        role: 'teacher',
        schoolId: ids.school,
        isService: false,
      });
    });

    it('accepts material far larger than the global 100kb body limit', async () => {
      const big = 'a'.repeat(1_500_000);
      const create = vi.spyOn(taughtMaterialsService, 'create').mockResolvedValue(row);
      const res = await request(createApp())
        .post('/api/v1/taught-materials')
        .set('Authorization', `Bearer ${classTeacher}`)
        .send(body({ taughtMaterial: big }));
      expect(res.status).toBe(201);
      expect(create.mock.calls[0]?.[0].taughtMaterial).toHaveLength(1_500_000);
      // The audit log records the size, not the text.
      const audit = auditCreate.mock.calls[0]?.[0] as {
        diff: Record<string, unknown>;
      };
      expect(audit.diff.taughtMaterial).toBe('[Text: 1500000 characters]');
    });

    it('rejects a missing chapter or empty material (400)', async () => {
      const res = await request(createApp())
        .post('/api/v1/taught-materials')
        .set('Authorization', `Bearer ${teacher}`)
        .send(body({ chapterId: undefined, taughtMaterial: '  ' }));
      expect(res.status).toBe(400);
    });

    it.each(['admin', 'principal', 'student'])('forbids a %s (403)', async (role) => {
      const res = await request(createApp())
        .post('/api/v1/taught-materials')
        .set('Authorization', `Bearer ${token(role, ids.school)}`)
        .send(body());
      expect(res.status).toBe(403);
    });

    it('requires a login (401)', async () => {
      const res = await request(createApp()).post('/api/v1/taught-materials').send(body());
      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/v1/taught-materials', () => {
    const summary = {
      id: row.id,
      topicId: row.topicId,
      title: row.title,
      schoolId: ids.school,
      gradeId: ids.grade,
      subjectId: ids.subject,
      chapterId: ids.chapter,
      preview: 'Ohm’s law',
      materialLength: 9,
      hasNotes: false,
      hasQuiz: false,
      createdBy: ids.user,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };

    it("lists a chapter's materials for a teacher, with default limit", async () => {
      const list = vi.spyOn(taughtMaterialsService, 'list').mockResolvedValue([summary]);
      const res = await request(createApp())
        .get(`/api/v1/taught-materials?chapterId=${ids.chapter}`)
        .set('Authorization', `Bearer ${classTeacher}`);
      expect(res.status).toBe(200);
      expect(res.body.data[0].topicId).toBe('phy-10-ohms-law');
      expect(list).toHaveBeenCalledWith(
        { chapterId: ids.chapter, limit: 50 },
        expect.objectContaining({ role: 'class_teacher', schoolId: ids.school }),
      );
    });

    it('rejects bad filters (400) and other roles (403)', async () => {
      const app = createApp();
      const bad = await request(app)
        .get('/api/v1/taught-materials?chapterId=nope&limit=500')
        .set('Authorization', `Bearer ${teacher}`);
      const student = await request(app)
        .get('/api/v1/taught-materials')
        .set('Authorization', `Bearer ${token('student', ids.school)}`);
      expect([bad.status, student.status]).toEqual([400, 403]);
    });

    it('is not open to the AI service key (401)', async () => {
      const res = await request(createApp())
        .get('/api/v1/taught-materials')
        .set('X-Service-Key', SERVICE_KEY);
      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/v1/taught-materials/:topicId', () => {
    it('returns the material with its notes and quiz', async () => {
      vi.spyOn(taughtMaterialsService, 'getByTopicId').mockResolvedValue({
        ...row,
        notes: { title: 'Notes' },
      });
      const res = await request(createApp())
        .get('/api/v1/taught-materials/phy-10-ohms-law')
        .set('Authorization', `Bearer ${superAdmin}`);
      expect(res.status).toBe(200);
      expect(res.body.data.notes).toEqual({ title: 'Notes' });
    });

    it('lets the AI service read it with its key', async () => {
      const get = vi.spyOn(taughtMaterialsService, 'getByTopicId').mockResolvedValue(row);
      const res = await request(createApp())
        .get('/api/v1/taught-materials/phy-10-ohms-law')
        .set('X-Service-Key', SERVICE_KEY);
      expect(res.status).toBe(200);
      expect(res.body.data.taughtMaterial).toBe('Ohm’s law');
      expect(get).toHaveBeenCalledWith(
        'phy-10-ohms-law',
        expect.objectContaining({ isService: true, role: undefined }),
      );
    });

    it('rejects a wrong service key even with a valid login (401)', async () => {
      const res = await request(createApp())
        .get('/api/v1/taught-materials/phy-10-ohms-law')
        .set('Authorization', `Bearer ${teacher}`)
        .set('X-Service-Key', 'wrong');
      expect(res.status).toBe(401);
    });

    it('still forbids a student (403)', async () => {
      const res = await request(createApp())
        .get('/api/v1/taught-materials/phy-10-ohms-law')
        .set('Authorization', `Bearer ${token('student', ids.school)}`);
      expect(res.status).toBe(403);
    });

    it('404s for an unknown topic', async () => {
      vi.spyOn(taughtMaterialsService, 'getByTopicId').mockRejectedValue(
        new NotFoundError('Taught material not found'),
      );
      const res = await request(createApp())
        .get('/api/v1/taught-materials/unknown')
        .set('Authorization', `Bearer ${teacher}`);
      expect(res.status).toBe(404);
    });

    it('rejects a malformed topic id (400)', async () => {
      const res = await request(createApp())
        .get('/api/v1/taught-materials/bad%20id!')
        .set('Authorization', `Bearer ${teacher}`);
      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/v1/taught-materials/:topicId/content', () => {
    const quiz = { questions: [{ q: 'What is V = IR?', answer: "Ohm's law" }] };

    it('lets the AI service store the quiz JSON with its key', async () => {
      const save = vi
        .spyOn(taughtMaterialsService, 'saveContent')
        .mockResolvedValue({ ...row, quiz });
      const res = await request(createApp())
        .post('/api/v1/taught-materials/phy-10-ohms-law/content')
        .set('X-Service-Key', SERVICE_KEY)
        .send({ type: 'quiz', data: quiz });
      expect(res.status).toBe(200);
      expect(res.body.data.quiz).toEqual(quiz);
      expect(save).toHaveBeenCalledWith(
        'phy-10-ohms-law',
        { type: 'quiz', data: quiz },
        expect.objectContaining({ isService: true }),
      );
    });

    it('also accepts the second key while keys are being rotated', async () => {
      vi.spyOn(taughtMaterialsService, 'saveContent').mockResolvedValue({ ...row, quiz });
      const res = await request(createApp())
        .post('/api/v1/taught-materials/phy-10-ohms-law/content')
        .set('X-Service-Key', OLD_SERVICE_KEY)
        .send({ type: 'quiz', data: quiz });
      expect(res.status).toBe(200);
    });

    it.each([
      ['a teacher login token', { Authorization: `Bearer ${teacher}` }],
      ['a super admin login token', { Authorization: `Bearer ${superAdmin}` }],
      ['a wrong key', { 'X-Service-Key': 'x'.repeat(64) }],
      ['no credentials', {}],
    ])('rejects %s (401)', async (_name, headers) => {
      const save = vi.spyOn(taughtMaterialsService, 'saveContent');
      const res = await request(createApp())
        .post('/api/v1/taught-materials/phy-10-ohms-law/content')
        .set(headers)
        .send({ type: 'quiz', data: quiz });
      expect(res.status).toBe(401);
      expect(save).not.toHaveBeenCalled();
    });

    it('rejects every key when none are configured (401)', async () => {
      setServiceKeys([]);
      const res = await request(createApp())
        .post('/api/v1/taught-materials/phy-10-ohms-law/content')
        .set('X-Service-Key', SERVICE_KEY)
        .send({ type: 'quiz', data: quiz });
      expect(res.status).toBe(401);
    });

    it('rejects an unknown type or non-JSON data (400)', async () => {
      const app = createApp();
      const wrongType = await request(app)
        .post('/api/v1/taught-materials/phy-10-ohms-law/content')
        .set('X-Service-Key', SERVICE_KEY)
        .send({ type: 'summary', data: {} });
      const wrongData = await request(app)
        .post('/api/v1/taught-materials/phy-10-ohms-law/content')
        .set('X-Service-Key', SERVICE_KEY)
        .send({ type: 'notes', data: 'text' });
      expect([wrongType.status, wrongData.status]).toEqual([400, 400]);
    });
  });

  describe('DELETE /api/v1/taught-materials/:topicId', () => {
    it('soft-deletes (204)', async () => {
      const remove = vi.spyOn(taughtMaterialsService, 'remove').mockResolvedValue();
      const res = await request(createApp())
        .delete('/api/v1/taught-materials/phy-10-ohms-law')
        .set('Authorization', `Bearer ${teacher}`);
      expect(res.status).toBe(204);
      expect(remove).toHaveBeenCalledWith(
        'phy-10-ohms-law',
        expect.objectContaining({ role: 'teacher' }),
      );
    });
  });
});
