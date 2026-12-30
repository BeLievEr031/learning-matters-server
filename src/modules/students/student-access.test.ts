import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { env } from '../../config/env.js';
import { StudentAccessService } from './student-access.service.js';
import { studentsRepository } from './students.repository.js';
import { subjectsRepository } from '../subjects/subjects.repository.js';
import { chaptersRepository } from '../chapters/chapters.repository.js';
import { materialsRepository } from '../chapters/materials/materials.repository.js';
import { auditLogsRepository } from '../audit-logs/audit-logs.repository.js';
import type { Student } from '../../db/schema/students.js';
import type { Chapter } from '../../db/schema/chapters.js';
import type { GradeSubject } from '../../db/schema/subjects.js';
import type { ErrorResponsePayload } from '../../middleware/error-handler.js';

const schoolId = '11111111-1111-4111-a111-111111111111';
const ownGradeId = '22222222-2222-4222-a222-222222222222';
const subjectId = '33333333-3333-4333-a333-333333333333';
const chapterId = '44444444-4444-4444-a444-444444444444';
const studentUserId = '55555555-5555-4555-a555-555555555555';

const student = {
  id: '66666666-6666-4666-a666-666666666666',
  schoolId,
  gradeId: ownGradeId,
  userId: studentUserId,
  status: 'active',
} as Student;

const chapter = {
  id: chapterId,
  schoolId,
  subjectId,
  chapterNumber: 1,
  title: 'Light',
  status: 'active',
} as Chapter;

const assignment = { gradeId: ownGradeId, subjectId, schoolId } as GradeSubject;

describe('StudentAccessService', () => {
  const studentsRepo = { findByUserId: vi.fn() };
  const subjectsRepo = { findGradeSubject: vi.fn() };
  const chaptersRepo = { findById: vi.fn() };
  const service = new StudentAccessService(
    studentsRepo as never,
    subjectsRepo as never,
    chaptersRepo as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('allows a subject assigned to the student grade', async () => {
    studentsRepo.findByUserId.mockResolvedValue(student);
    subjectsRepo.findGradeSubject.mockResolvedValue(assignment);
    await expect(
      service.assertSubjectInOwnGrade(studentUserId, subjectId),
    ).resolves.toBeUndefined();
    expect(subjectsRepo.findGradeSubject).toHaveBeenCalledWith(ownGradeId, subjectId);
  });

  it('blocks a subject from another grade', async () => {
    studentsRepo.findByUserId.mockResolvedValue(student);
    subjectsRepo.findGradeSubject.mockResolvedValue(null);
    await expect(service.assertSubjectInOwnGrade(studentUserId, subjectId)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('blocks accounts with no active student profile', async () => {
    studentsRepo.findByUserId.mockResolvedValue({ ...student, status: 'inactive' });
    await expect(service.assertSubjectInOwnGrade(studentUserId, subjectId)).rejects.toMatchObject({
      statusCode: 403,
    });
    studentsRepo.findByUserId.mockResolvedValue(null);
    await expect(service.assertSubjectInOwnGrade(studentUserId, subjectId)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('checks a chapter through its subject, and 404s for a missing chapter', async () => {
    chaptersRepo.findById.mockResolvedValue(chapter);
    studentsRepo.findByUserId.mockResolvedValue(student);
    subjectsRepo.findGradeSubject.mockResolvedValue(assignment);
    await expect(
      service.assertChapterInOwnGrade(studentUserId, chapterId),
    ).resolves.toBeUndefined();

    chaptersRepo.findById.mockResolvedValue(null);
    await expect(service.assertChapterInOwnGrade(studentUserId, chapterId)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('restrictStudentToOwnGrade on chapter routes', () => {
  const app = createApp();
  const studentToken = jwt.sign(
    { sub: studentUserId, role: 'student', schoolId, jti: 'stu-jti' },
    env.JWT_ACCESS_SECRET,
  );
  const teacherToken = jwt.sign(
    { sub: 'teacher-user', role: 'teacher', schoolId, jti: 'teach-jti' },
    env.JWT_ACCESS_SECRET,
  );

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditLogsRepository, 'create').mockResolvedValue({} as never);
    vi.spyOn(chaptersRepository, 'findById').mockResolvedValue(chapter);
    vi.spyOn(materialsRepository, 'listByChapter').mockResolvedValue([]);
  });

  it('lets a student read materials of a chapter in their grade', async () => {
    vi.spyOn(studentsRepository, 'findByUserId').mockResolvedValue(student);
    vi.spyOn(subjectsRepository, 'findGradeSubject').mockResolvedValue(assignment);

    const res = await request(app)
      .get(`/api/v1/chapters/${chapterId}/materials`)
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.status).toBe(200);
  });

  it('answers 403 when the chapter belongs to another grade', async () => {
    vi.spyOn(studentsRepository, 'findByUserId').mockResolvedValue(student);
    vi.spyOn(subjectsRepository, 'findGradeSubject').mockResolvedValue(null);

    for (const path of [
      `/api/v1/chapters/${chapterId}`,
      `/api/v1/chapters/${chapterId}/materials`,
      `/api/v1/chapters/${chapterId}/notes`,
      `/api/v1/subjects/${subjectId}/chapters`,
    ]) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${studentToken}`);
      expect(res.status, path).toBe(403);
      expect((res.body as ErrorResponsePayload).error.message).toContain('not part of your grade');
    }
  });

  it('does not apply to staff', async () => {
    const findByUserId = vi.spyOn(studentsRepository, 'findByUserId');

    const res = await request(app)
      .get(`/api/v1/chapters/${chapterId}/materials`)
      .set('Authorization', `Bearer ${teacherToken}`);

    expect(res.status).toBe(200);
    expect(findByUserId).not.toHaveBeenCalled();
  });
});
