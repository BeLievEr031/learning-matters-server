import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { env } from '../../config/env.js';
import { auditLogsRepository } from '../audit-logs/audit-logs.repository.js';
import { labPracticalsService } from './lab-practicals.service.js';
import {
  practicalRow,
  ids,
  summaryRow,
  zincPracticalJson,
} from './__fixtures__/lab-practical.fixtures.js';
import { BadRequestError } from '../../lib/app-error.js';

const token = (role: string, schoolId: string | null) =>
  jwt.sign({ sub: ids.user, role, schoolId, jti: `${role}-jti` }, env.JWT_ACCESS_SECRET);

const superAdmin = token('super_admin', null);
const admin = token('admin', ids.school);
const teacher = token('teacher', ids.school);
const student = token('student', ids.school);

const detail = { ...practicalRow(), subjectName: 'Science', grades: [] };
const page = {
  success: true,
  data: [{ ...summaryRow(), grades: [] }],
  pageInfo: { nextCursor: null, hasMore: false },
};

describe('Lab practicals API', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditLogsRepository, 'create').mockResolvedValue({} as never);
  });

  const body = () => ({
    schoolId: ids.school,
    subjectId: ids.subject,
    gradeIds: [ids.grade9, ids.grade10],
    definition: zincPracticalJson(),
  });

  describe('POST /api/v1/lab-practicals', () => {
    it('lets a super admin upload a practical for several grades (201)', async () => {
      const create = vi.spyOn(labPracticalsService, 'createPractical').mockResolvedValue(detail);
      const res = await request(createApp())
        .post('/api/v1/lab-practicals')
        .set('Authorization', `Bearer ${superAdmin}`)
        .send(body());

      expect(res.status).toBe(201);
      expect(res.body.data.slug).toBe('zinc-dilute-sulphuric-acid');
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ gradeIds: [ids.grade9, ids.grade10], status: 'published' }),
        ids.user,
      );
    });

    it.each([
      ['school admin', admin],
      ['teacher', teacher],
      ['student', student],
    ])('forbids a %s (403)', async (_name, tok) => {
      const res = await request(createApp())
        .post('/api/v1/lab-practicals')
        .set('Authorization', `Bearer ${tok}`)
        .send(body());
      expect(res.status).toBe(403);
    });

    it('requires at least one grade and no duplicates (400)', async () => {
      const app = createApp();
      const empty = await request(app)
        .post('/api/v1/lab-practicals')
        .set('Authorization', `Bearer ${superAdmin}`)
        .send({ ...body(), gradeIds: [] });
      expect(empty.status).toBe(400);

      const dupes = await request(app)
        .post('/api/v1/lab-practicals')
        .set('Authorization', `Bearer ${superAdmin}`)
        .send({ ...body(), gradeIds: [ids.grade9, ids.grade9] });
      expect(dupes.status).toBe(400);
    });

    it('returns the JSON errors when the practical is invalid (400)', async () => {
      vi.spyOn(labPracticalsService, 'createPractical').mockRejectedValue(
        new BadRequestError('The practical JSON is not valid', {
          errors: [{ path: 'aim', message: 'is required' }],
        }),
      );
      const res = await request(createApp())
        .post('/api/v1/lab-practicals')
        .set('Authorization', `Bearer ${superAdmin}`)
        .send(body());
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('"path":"aim"');
    });

    it('requires login (401)', async () => {
      const res = await request(createApp()).post('/api/v1/lab-practicals').send(body());
      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/v1/lab-practicals/form-options', () => {
    it('returns subjects with their grades for super admins', async () => {
      vi.spyOn(labPracticalsService, 'getUploadFormOptions').mockResolvedValue({ subjects: [] });
      const res = await request(createApp())
        .get(`/api/v1/lab-practicals/form-options?schoolId=${ids.school}`)
        .set('Authorization', `Bearer ${superAdmin}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ subjects: [] });
    });

    it('requires a school and a super admin', async () => {
      const app = createApp();
      const noSchool = await request(app)
        .get('/api/v1/lab-practicals/form-options')
        .set('Authorization', `Bearer ${superAdmin}`);
      expect(noSchool.status).toBe(400);
      const asAdmin = await request(app)
        .get(`/api/v1/lab-practicals/form-options?schoolId=${ids.school}`)
        .set('Authorization', `Bearer ${admin}`);
      expect(asAdmin.status).toBe(403);
    });
  });

  describe('GET /api/v1/lab-practicals', () => {
    it("lets teachers list their school's practicals", async () => {
      const list = vi.spyOn(labPracticalsService, 'listPracticals').mockResolvedValue(page);
      const res = await request(createApp())
        .get('/api/v1/lab-practicals')
        .set('Authorization', `Bearer ${teacher}`);
      expect(res.status).toBe(200);
      expect(list).toHaveBeenCalledWith(expect.any(Object), ids.school, 'teacher');
    });
  });

  describe('POST /api/v1/lab-practicals/validate', () => {
    it('checks a practical JSON without saving', async () => {
      const bad = zincPracticalJson();
      delete bad.title;
      const res = await request(createApp())
        .post('/api/v1/lab-practicals/validate')
        .set('Authorization', `Bearer ${superAdmin}`)
        .send({ definition: bad });
      expect(res.status).toBe(200);
      expect(res.body.data.valid).toBe(false);
      expect(res.body.data.errors).toContainEqual({ path: 'title', message: 'is required' });
    });
  });

  describe('GET /api/v1/subjects/:subjectId/practicals', () => {
    it("shows a subject's practicals to school staff", async () => {
      const list = vi.spyOn(labPracticalsService, 'listSubjectPracticals').mockResolvedValue(page);
      const res = await request(createApp())
        .get(`/api/v1/subjects/${ids.subject}/practicals?gradeId=${ids.grade9}`)
        .set('Authorization', `Bearer ${teacher}`);
      expect(res.status).toBe(200);
      expect(res.body.data[0].title).toBe('Reaction of zinc with dilute sulphuric acid');
      expect(list).toHaveBeenCalledWith(
        ids.subject,
        expect.objectContaining({ gradeId: ids.grade9 }),
        ids.school,
        'teacher',
      );
    });

    it('is not for students (403)', async () => {
      const res = await request(createApp())
        .get(`/api/v1/subjects/${ids.subject}/practicals`)
        .set('Authorization', `Bearer ${student}`);
      expect(res.status).toBe(403);
    });
  });

  describe('PATCH and DELETE /api/v1/lab-practicals/:practicalId', () => {
    it('lets a super admin change the grades', async () => {
      const update = vi.spyOn(labPracticalsService, 'updatePractical').mockResolvedValue(detail);
      const res = await request(createApp())
        .patch(`/api/v1/lab-practicals/${ids.practical}`)
        .set('Authorization', `Bearer ${superAdmin}`)
        .send({ gradeIds: [ids.grade10] });
      expect(res.status).toBe(200);
      expect(update).toHaveBeenCalledWith(ids.practical, { gradeIds: [ids.grade10] }, ids.user);
    });

    it('rejects an empty update (400) and non super admins (403)', async () => {
      const app = createApp();
      const empty = await request(app)
        .patch(`/api/v1/lab-practicals/${ids.practical}`)
        .set('Authorization', `Bearer ${superAdmin}`)
        .send({});
      expect(empty.status).toBe(400);

      const forbidden = await request(app)
        .delete(`/api/v1/lab-practicals/${ids.practical}`)
        .set('Authorization', `Bearer ${admin}`);
      expect(forbidden.status).toBe(403);
    });

    it('soft-deletes (204)', async () => {
      vi.spyOn(labPracticalsService, 'deletePractical').mockResolvedValue();
      const res = await request(createApp())
        .delete(`/api/v1/lab-practicals/${ids.practical}`)
        .set('Authorization', `Bearer ${superAdmin}`);
      expect(res.status).toBe(204);
    });
  });

  describe('GET /api/v1/students/me/lab-practicals', () => {
    it("lists the student's practicals", async () => {
      vi.spyOn(labPracticalsService, 'listMyPracticals').mockResolvedValue(page.data);
      const res = await request(createApp())
        .get('/api/v1/students/me/lab-practicals')
        .set('Authorization', `Bearer ${student}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
    });

    it('returns one practical with its JSON', async () => {
      vi.spyOn(labPracticalsService, 'getMyPractical').mockResolvedValue(detail);
      const res = await request(createApp())
        .get(`/api/v1/students/me/lab-practicals/${ids.practical}`)
        .set('Authorization', `Bearer ${student}`);
      expect(res.status).toBe(200);
      expect(res.body.data.definition.id).toBe('zinc-dilute-sulphuric-acid');
    });

    it('is only for students (403)', async () => {
      const res = await request(createApp())
        .get('/api/v1/students/me/lab-practicals')
        .set('Authorization', `Bearer ${teacher}`);
      expect(res.status).toBe(403);
    });
  });
});
