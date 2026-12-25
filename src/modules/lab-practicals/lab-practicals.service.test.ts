import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LabPracticalsService } from './lab-practicals.service.js';
import { LabPracticalsRepository } from './lab-practicals.repository.js';
import { SchoolsRepository } from '../schools/schools.repository.js';
import { SubjectsRepository } from '../subjects/subjects.repository.js';
import { GradesRepository } from '../grades/grades.repository.js';
import { StudentsRepository } from '../students/students.repository.js';
import type { Transaction } from '../../db/transaction.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/app-error.js';
import {
  grade,
  gradeSubject,
  ids,
  practicalRow,
  school,
  studentProfile,
  subject,
  summaryRow,
  zincPracticalJson,
} from './__fixtures__/lab-practical.fixtures.js';

describe('LabPracticalsService', () => {
  let repo: LabPracticalsRepository;
  let schoolsRepo: SchoolsRepository;
  let subjectsRepo: SubjectsRepository;
  let gradesRepo: GradesRepository;
  let studentsRepo: StudentsRepository;
  let service: LabPracticalsService;

  const tx = {} as Transaction;

  beforeEach(() => {
    repo = new LabPracticalsRepository();
    schoolsRepo = new SchoolsRepository();
    subjectsRepo = new SubjectsRepository();
    gradesRepo = new GradesRepository();
    studentsRepo = new StudentsRepository();
    service = new LabPracticalsService(
      repo,
      schoolsRepo,
      subjectsRepo,
      gradesRepo,
      studentsRepo,
      (fn) => fn(tx),
    );

    vi.spyOn(schoolsRepo, 'findById').mockResolvedValue(school);
    vi.spyOn(subjectsRepo, 'findById').mockResolvedValue(subject);
    vi.spyOn(gradesRepo, 'findById').mockImplementation((id) =>
      Promise.resolve(id === ids.grade9 ? grade(ids.grade9, 9) : grade(ids.grade10, 10)),
    );
    vi.spyOn(subjectsRepo, 'findGradeSubject').mockImplementation((gradeId) =>
      Promise.resolve(gradeSubject(gradeId)),
    );
    vi.spyOn(repo, 'findBySchoolAndSlug').mockResolvedValue(null);
    vi.spyOn(repo, 'gradesFor').mockResolvedValue(
      new Map([
        [
          ids.practical,
          [
            { id: ids.grade9, name: 'Grade 9 - A', gradeNumber: 9, section: 'A' },
            { id: ids.grade10, name: 'Grade 10 - A', gradeNumber: 10, section: 'A' },
          ],
        ],
      ]),
    );
    vi.spyOn(repo, 'subjectName').mockResolvedValue('Science');
  });

  const createInput = (definition: Record<string, unknown> = zincPracticalJson()) => ({
    schoolId: ids.school,
    subjectId: ids.subject,
    gradeIds: [ids.grade9, ids.grade10],
    definition,
    status: 'published' as const,
  });

  describe('validateDefinition', () => {
    it('summarises a valid practical', () => {
      expect(service.validateDefinition(zincPracticalJson())).toEqual({
        valid: true,
        errors: [],
        summary: {
          id: 'zinc-dilute-sulphuric-acid',
          title: 'Reaction of zinc with dilute sulphuric acid',
          subject: 'chemistry',
          grade: 'Class 10',
          steps: 5,
        },
      });
    });

    it('lists problems with JSON paths', () => {
      const bad = zincPracticalJson();
      delete bad.aim;
      const report = service.validateDefinition(bad);
      expect(report.valid).toBe(false);
      expect(report.errors).toContainEqual({ path: 'aim', message: 'is required' });
    });

    it('rejects a lab subject the app has no engine for', () => {
      const report = service.validateDefinition({ ...zincPracticalJson(), subject: 'maths' });
      expect(report.valid).toBe(false);
      expect(report.errors).toEqual([
        {
          path: 'subject',
          message:
            '"maths" is not an available lab subject (available: chemistry, physics, biology)',
        },
      ]);
    });

    it('accepts a biology practical', () => {
      const report = service.validateDefinition({ ...zincPracticalJson(), subject: 'biology' });
      expect(report.valid).toBe(true);
      expect(report.summary?.subject).toBe('biology');
    });
  });

  describe('createPractical', () => {
    it('stores the practical with fields read from the JSON and shares it with all grades', async () => {
      const create = vi.spyOn(repo, 'create').mockResolvedValue(practicalRow());

      const result = await service.createPractical(createInput(), ids.user);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          schoolId: ids.school,
          subjectId: ids.subject,
          slug: 'zinc-dilute-sulphuric-acid',
          title: 'Reaction of zinc with dilute sulphuric acid',
          labSubject: 'chemistry',
          schemaVersion: 1,
          status: 'published',
          createdBy: ids.user,
        }),
        [ids.grade9, ids.grade10],
        tx,
      );
      expect(result.grades.map((g) => g.id)).toEqual([ids.grade9, ids.grade10]);
      expect(result.subjectName).toBe('Science');
    });

    it('rejects invalid JSON with the list of errors', async () => {
      const bad = zincPracticalJson();
      bad.steps = [];
      const err = await service
        .createPractical(createInput(bad), ids.user)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestError);
      expect((err as BadRequestError).details).toEqual({
        errors: [{ path: 'steps', message: 'needs at least one step' }],
      });
    });

    it('requires the school to exist', async () => {
      vi.spyOn(schoolsRepo, 'findById').mockResolvedValue(null);
      await expect(service.createPractical(createInput(), ids.user)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });

    it('requires the subject to belong to the school', async () => {
      vi.spyOn(subjectsRepo, 'findById').mockResolvedValue({
        ...subject,
        schoolId: ids.otherSchool,
      });
      await expect(service.createPractical(createInput(), ids.user)).rejects.toThrow(
        'The subject does not belong to the selected school',
      );
    });

    it('requires the subject to be taught in every chosen grade', async () => {
      vi.spyOn(subjectsRepo, 'findGradeSubject').mockImplementation((gradeId) =>
        Promise.resolve(gradeId === ids.grade9 ? null : gradeSubject(gradeId)),
      );
      const err = await service.createPractical(createInput(), ids.user).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestError);
      expect((err as BadRequestError).details).toEqual({
        grades: ['Science is not taught in Grade 9 - A'],
      });
    });

    it('rejects grades from another school', async () => {
      vi.spyOn(gradesRepo, 'findById').mockResolvedValue(grade(ids.grade9, 9, ids.otherSchool));
      const err = await service.createPractical(createInput(), ids.user).catch((e: unknown) => e);
      expect((err as BadRequestError).details).toEqual({
        grades: [
          'Grade 9 - A belongs to a different school',
          'Grade 9 - A belongs to a different school',
        ],
      });
    });

    it('rejects a second practical with the same JSON id in a school', async () => {
      vi.spyOn(repo, 'findBySchoolAndSlug').mockResolvedValue(practicalRow());
      await expect(service.createPractical(createInput(), ids.user)).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  describe('updatePractical', () => {
    beforeEach(() => {
      vi.spyOn(repo, 'findById').mockResolvedValue(practicalRow());
    });

    it('replaces the JSON and bumps the version', async () => {
      const update = vi.spyOn(repo, 'update').mockResolvedValue(practicalRow({ version: 2 }));
      const json = zincPracticalJson();
      json.title = 'Zinc and acid (revised)';

      const result = await service.updatePractical(ids.practical, { definition: json }, ids.user);

      expect(update).toHaveBeenCalledWith(
        ids.practical,
        expect.objectContaining({
          title: 'Zinc and acid (revised)',
          bumpVersion: true,
          updatedBy: ids.user,
        }),
        tx,
      );
      expect(result.version).toBe(2);
    });

    it('replaces the grade list after checking the new grades', async () => {
      vi.spyOn(repo, 'update').mockResolvedValue(practicalRow());
      const replace = vi.spyOn(repo, 'replaceGrades').mockResolvedValue();
      const gradeCheck = vi.spyOn(subjectsRepo, 'findGradeSubject');

      await service.updatePractical(ids.practical, { gradeIds: [ids.grade10] }, ids.user);

      expect(gradeCheck).toHaveBeenCalledWith(ids.grade10, ids.subject);
      expect(replace).toHaveBeenCalledWith(ids.practical, ids.school, [ids.grade10], tx);
    });

    it('re-checks existing grades when only the subject changes', async () => {
      vi.spyOn(subjectsRepo, 'findGradeSubject').mockResolvedValue(
        gradeSubject(ids.grade9, 'inactive'),
      );
      await expect(
        service.updatePractical(ids.practical, { subjectId: ids.subject }, ids.user),
      ).rejects.toBeInstanceOf(BadRequestError);
    });

    it('does not bump the version for a status change only', async () => {
      const update = vi
        .spyOn(repo, 'update')
        .mockResolvedValue(practicalRow({ status: 'archived' }));
      await service.updatePractical(ids.practical, { status: 'archived' }, ids.user);
      expect(update.mock.calls[0]?.[1]).not.toHaveProperty('bumpVersion');
    });

    it('404s for a missing practical', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(null);
      await expect(
        service.updatePractical(ids.practical, { status: 'draft' }, ids.user),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('getUploadFormOptions', () => {
    it('groups grades under each subject', async () => {
      vi.spyOn(repo, 'subjectGradePairs').mockResolvedValue([
        {
          subjectId: ids.subject,
          subjectName: 'Science',
          subjectCode: 'SCI',
          gradeId: ids.grade9,
          gradeName: 'Grade 9 - A',
          gradeNumber: 9,
          section: 'A',
        },
        {
          subjectId: ids.subject,
          subjectName: 'Science',
          subjectCode: 'SCI',
          gradeId: ids.grade10,
          gradeName: 'Grade 10 - A',
          gradeNumber: 10,
          section: 'A',
        },
      ]);
      const options = await service.getUploadFormOptions(ids.school);
      expect(options.subjects).toEqual([
        {
          id: ids.subject,
          name: 'Science',
          code: 'SCI',
          grades: [
            { id: ids.grade9, name: 'Grade 9 - A', gradeNumber: 9, section: 'A' },
            { id: ids.grade10, name: 'Grade 10 - A', gradeNumber: 10, section: 'A' },
          ],
        },
      ]);
    });

    it('404s for an unknown school', async () => {
      vi.spyOn(schoolsRepo, 'findById').mockResolvedValue(null);
      await expect(service.getUploadFormOptions(ids.school)).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('listing', () => {
    it('limits school staff to their own school and lets super admins pick', async () => {
      const list = vi.spyOn(repo, 'list').mockResolvedValue([summaryRow()]);

      await service.listPracticals({ schoolId: ids.otherSchool }, ids.school, 'admin');
      expect(list.mock.calls[0]?.[0]).toMatchObject({ schoolId: ids.school });

      await service.listPracticals({ schoolId: ids.otherSchool }, null, 'super_admin');
      expect(list.mock.calls[1]?.[0]).toMatchObject({ schoolId: ids.otherSchool });
    });

    it('returns a page with grades attached', async () => {
      vi.spyOn(repo, 'list').mockResolvedValue([summaryRow()]);
      const page = await service.listSubjectPracticals(ids.subject, {}, ids.school, 'teacher');
      expect(page.data[0]?.grades).toHaveLength(2);
      expect(page.pageInfo.hasMore).toBe(false);
    });

    it('blocks a subject from another school', async () => {
      vi.spyOn(subjectsRepo, 'findById').mockResolvedValue({
        ...subject,
        schoolId: ids.otherSchool,
      });
      await expect(
        service.listSubjectPracticals(ids.subject, {}, ids.school, 'admin'),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  describe('students', () => {
    beforeEach(() => {
      vi.spyOn(studentsRepo, 'findProfileByUserId').mockResolvedValue(studentProfile());
    });

    it("lists only published practicals for the student's own grade", async () => {
      const list = vi.spyOn(repo, 'list').mockResolvedValue([summaryRow()]);
      await service.listMyPracticals(ids.user, { subjectId: ids.subject });
      expect(list.mock.calls[0]?.[0]).toEqual({
        schoolId: ids.school,
        gradeId: ids.grade10,
        subjectId: ids.subject,
        status: 'published',
      });
    });

    it('returns a practical shared with their grade', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(practicalRow());
      vi.spyOn(repo, 'isSharedWithGrade').mockResolvedValue(true);
      const result = await service.getMyPractical(ids.user, ids.practical);
      expect(result.definition).toMatchObject({ id: 'zinc-dilute-sulphuric-acid' });
    });

    it('hides drafts and practicals for other grades', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(practicalRow({ status: 'draft' }));
      vi.spyOn(repo, 'isSharedWithGrade').mockResolvedValue(true);
      await expect(service.getMyPractical(ids.user, ids.practical)).rejects.toBeInstanceOf(
        NotFoundError,
      );

      vi.spyOn(repo, 'findById').mockResolvedValue(practicalRow());
      vi.spyOn(repo, 'isSharedWithGrade').mockResolvedValue(false);
      await expect(service.getMyPractical(ids.user, ids.practical)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });

    it('blocks inactive students', async () => {
      vi.spyOn(studentsRepo, 'findProfileByUserId').mockResolvedValue({
        ...studentProfile(),
        status: 'suspended',
      });
      await expect(service.listMyPracticals(ids.user, {})).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});
