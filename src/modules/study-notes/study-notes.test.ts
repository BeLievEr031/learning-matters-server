import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { env } from '../../config/env.js';
import { chaptersRepository } from '../chapters/chapters.repository.js';
import { notesRepository } from '../chapters/notes/notes.repository.js';
import { subjectsRepository } from '../subjects/subjects.repository.js';
import { teachersRepository } from '../teachers/teachers.repository.js';
import { studyNotesGenerator } from './study-notes.generator.js';
import { studyNotesRepository } from './study-notes.repository.js';
import type { Chapter } from '../../db/schema/chapters.js';
import type { ChapterNote } from '../../db/schema/chapter-notes.js';
import type { Subject } from '../../db/schema/subjects.js';
import type { Teacher } from '../../db/schema/teachers.js';

describe('Study Notes API', () => {
  const schoolId = '11111111-1111-4111-a111-111111111111';
  const chapterId = '33333333-3333-4333-a333-333333333333';
  const subjectId = '44444444-4444-4444-a444-444444444444';
  const teacherId = '55555555-5555-4555-a555-555555555555';
  const teacherUserId = '66666666-6666-4666-a666-666666666666';

  const mockChapter = {
    id: chapterId,
    schoolId,
    subjectId,
    title: 'Photosynthesis',
  } as Chapter;
  const mockSubject = { id: subjectId, schoolId, name: 'Science' } as Subject;
  const mockTeacher = { id: teacherId, schoolId, userId: teacherUserId } as Teacher;
  const mockNote = {
    id: '88888888-8888-4888-a888-888888888888',
    chapterId,
    noteType: 'study_guide',
    content: '## 📘 Photosynthesis',
    isPublished: false,
  } as ChapterNote;

  const sign = (role: string) =>
    jwt.sign({ sub: teacherUserId, role, schoolId, jti: `${role}-jti` }, env.JWT_ACCESS_SECRET);

  const validBody = {
    chapterId,
    gradeLevel: 'Class 7',
    materialText: 'Plants make food using sunlight, water and carbon dioxide.',
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('creates study notes for a teacher (201)', async () => {
    vi.spyOn(chaptersRepository, 'findById').mockResolvedValue(mockChapter);
    vi.spyOn(subjectsRepository, 'findById').mockResolvedValue(mockSubject);
    vi.spyOn(teachersRepository, 'findByUserId').mockResolvedValue(mockTeacher);
    vi.spyOn(teachersRepository, 'hasTeacherSubjectAssignment').mockResolvedValue(true);
    vi.spyOn(studyNotesGenerator, 'generate').mockResolvedValue('## 📘 Photosynthesis');
    vi.spyOn(notesRepository, 'create').mockResolvedValue(mockNote);

    const res = await request(createApp())
      .post('/api/v1/study-notes')
      .set('Authorization', `Bearer ${sign('teacher')}`)
      .send(validBody);

    expect(res.status).toBe(201);
    expect(res.body.data.noteType).toBe('study_guide');
  });

  it.each(['class_teacher', 'admin', 'principal', 'student', 'super_admin'])(
    'returns 403 for %s',
    async (role) => {
      const res = await request(createApp())
        .post('/api/v1/study-notes')
        .set('Authorization', `Bearer ${sign(role)}`)
        .send(validBody);
      expect(res.status).toBe(403);
    },
  );

  it('returns 401 without a token', async () => {
    const res = await request(createApp()).post('/api/v1/study-notes').send(validBody);
    expect(res.status).toBe(401);
  });

  it('returns 400 when gradeLevel is missing', async () => {
    const res = await request(createApp())
      .post('/api/v1/study-notes')
      .set('Authorization', `Bearer ${sign('teacher')}`)
      .send({ chapterId, materialText: validBody.materialText });
    expect(res.status).toBe(400);
  });

  it('returns 503 when Gemini is not configured', async () => {
    vi.spyOn(chaptersRepository, 'findById').mockResolvedValue(mockChapter);
    vi.spyOn(subjectsRepository, 'findById').mockResolvedValue(mockSubject);
    vi.spyOn(teachersRepository, 'findByUserId').mockResolvedValue(mockTeacher);
    vi.spyOn(teachersRepository, 'hasTeacherSubjectAssignment').mockResolvedValue(true);

    const mutableEnv = env as { GEMINI_API_KEY?: string };
    const savedKey = mutableEnv.GEMINI_API_KEY;
    delete mutableEnv.GEMINI_API_KEY;
    try {
      const res = await request(createApp())
        .post('/api/v1/study-notes')
        .set('Authorization', `Bearer ${sign('teacher')}`)
        .send(validBody);

      expect(res.status).toBe(503);
    } finally {
      if (savedKey !== undefined) {
        mutableEnv.GEMINI_API_KEY = savedKey;
      }
    }
  });

  describe('CRUD', () => {
    const noteId = mockNote.id;

    it('GET / lists study notes (200)', async () => {
      vi.spyOn(studyNotesRepository, 'list').mockResolvedValue([mockNote]);
      const res = await request(createApp())
        .get(`/api/v1/study-notes?chapterId=${chapterId}&isPublished=false`)
        .set('Authorization', `Bearer ${sign('student')}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.pageInfo).toEqual({ nextCursor: null, hasMore: false });
    });

    it('GET / rejects an invalid chapterId (400)', async () => {
      const res = await request(createApp())
        .get('/api/v1/study-notes?chapterId=nope')
        .set('Authorization', `Bearer ${sign('teacher')}`);
      expect(res.status).toBe(400);
    });

    it('GET /:id returns a note (200)', async () => {
      vi.spyOn(studyNotesRepository, 'findById').mockResolvedValue({ ...mockNote, schoolId });
      const res = await request(createApp())
        .get(`/api/v1/study-notes/${noteId}`)
        .set('Authorization', `Bearer ${sign('teacher')}`);
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(noteId);
    });

    it('GET /:id returns 404 when missing', async () => {
      vi.spyOn(studyNotesRepository, 'findById').mockResolvedValue(null);
      const res = await request(createApp())
        .get(`/api/v1/study-notes/${noteId}`)
        .set('Authorization', `Bearer ${sign('teacher')}`);
      expect(res.status).toBe(404);
    });

    it('PATCH /:id updates for the authoring teacher (200)', async () => {
      const owned = { ...mockNote, schoolId, teacherId };
      vi.spyOn(studyNotesRepository, 'findById').mockResolvedValue(owned);
      vi.spyOn(teachersRepository, 'findByUserId').mockResolvedValue(mockTeacher);
      vi.spyOn(studyNotesRepository, 'update').mockResolvedValue({ ...owned, isPublished: true });

      const res = await request(createApp())
        .patch(`/api/v1/study-notes/${noteId}`)
        .set('Authorization', `Bearer ${sign('teacher')}`)
        .send({ isPublished: true });

      expect(res.status).toBe(200);
      expect(res.body.data.isPublished).toBe(true);
    });

    it('PATCH /:id rejects an empty body (400)', async () => {
      const res = await request(createApp())
        .patch(`/api/v1/study-notes/${noteId}`)
        .set('Authorization', `Bearer ${sign('teacher')}`)
        .send({});
      expect(res.status).toBe(400);
    });

    it.each(['student', 'principal', 'class_teacher'])(
      'PATCH /:id returns 403 for %s',
      async (role) => {
        const res = await request(createApp())
          .patch(`/api/v1/study-notes/${noteId}`)
          .set('Authorization', `Bearer ${sign(role)}`)
          .send({ title: 'New' });
        expect(res.status).toBe(403);
      },
    );

    it('DELETE /:id soft-deletes (204)', async () => {
      vi.spyOn(studyNotesRepository, 'findById').mockResolvedValue({ ...mockNote, schoolId });
      const softDelete = vi.spyOn(studyNotesRepository, 'softDelete').mockResolvedValue(true);

      const res = await request(createApp())
        .delete(`/api/v1/study-notes/${noteId}`)
        .set('Authorization', `Bearer ${sign('admin')}`);

      expect(res.status).toBe(204);
      expect(softDelete).toHaveBeenCalledWith(noteId);
    });

    it('DELETE /:id returns 403 for students', async () => {
      const res = await request(createApp())
        .delete(`/api/v1/study-notes/${noteId}`)
        .set('Authorization', `Bearer ${sign('student')}`);
      expect(res.status).toBe(403);
    });
  });
});
