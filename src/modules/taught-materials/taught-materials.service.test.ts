import { describe, it, expect, vi, beforeEach, type MockInstance } from 'vitest';
import { TaughtMaterialsService, type Caller } from './taught-materials.service.js';
import { TaughtMaterialsRepository } from './taught-materials.repository.js';
import { SchoolsRepository } from '../schools/schools.repository.js';
import { SubjectsRepository } from '../subjects/subjects.repository.js';
import { GradesRepository } from '../grades/grades.repository.js';
import { ChaptersRepository } from '../chapters/chapters.repository.js';
import { TeachersRepository } from '../teachers/teachers.repository.js';
import type { Chapter } from '../../db/schema/chapters.js';
import type { Teacher } from '../../db/schema/teachers.js';
import type { TaughtMaterial } from '../../db/schema/taught-materials.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/app-error.js';
import {
  grade,
  gradeSubject,
  school,
  subject,
} from '../lab-practicals/__fixtures__/lab-practical.fixtures.js';

const ids = {
  school: subject.schoolId,
  otherSchool: '99999999-9999-4999-a999-999999999999',
  grade: '33333333-3333-4333-a333-333333333333',
  subject: subject.id,
  chapter: '55555555-5555-4555-a555-555555555555',
  user: '66666666-6666-4666-a666-666666666666',
  teacher: '77777777-7777-4777-a777-777777777777',
  material: '88888888-8888-4888-a888-888888888888',
};

const chapter = {
  id: ids.chapter,
  schoolId: ids.school,
  subjectId: ids.subject,
  title: 'Electricity',
} as Chapter;
const teacherProfile = { id: ids.teacher, userId: ids.user, schoolId: ids.school } as Teacher;

const material = (over: Partial<TaughtMaterial> = {}): TaughtMaterial => ({
  id: ids.material,
  topicId: 'phy-10-ohms-law',
  schoolId: ids.school,
  gradeId: ids.grade,
  subjectId: ids.subject,
  chapterId: ids.chapter,
  title: null,
  taughtMaterial: 'Today we learnt Ohm’s law: V = IR.',
  notes: null,
  quiz: null,
  createdBy: ids.user,
  createdAt: new Date('2026-12-27T10:00:00Z'),
  updatedAt: new Date('2026-12-27T10:00:00Z'),
  deletedAt: null,
  ...over,
});

const teacher: Caller = { userId: ids.user, role: 'teacher', schoolId: ids.school };
const superAdmin: Caller = { userId: ids.user, role: 'super_admin', schoolId: null };
const aiService: Caller = {
  userId: undefined,
  role: undefined,
  schoolId: undefined,
  isService: true,
};

describe('TaughtMaterialsService', () => {
  let repo: TaughtMaterialsRepository;
  let schoolsRepo: SchoolsRepository;
  let subjectsRepo: SubjectsRepository;
  let gradesRepo: GradesRepository;
  let chaptersRepo: ChaptersRepository;
  let teachersRepo: TeachersRepository;
  let service: TaughtMaterialsService;
  let notifyLessonReady: ReturnType<typeof vi.fn<(taughtMaterialId: string) => Promise<void>>>;
  let findGrade: MockInstance<GradesRepository['findById']>;
  let findGradeSubject: MockInstance<SubjectsRepository['findGradeSubject']>;
  let findChapter: MockInstance<ChaptersRepository['findById']>;
  let teacherTeaches: MockInstance<TaughtMaterialsRepository['teacherTeaches']>;
  let findByTopicId: MockInstance<TaughtMaterialsRepository['findByTopicId']>;

  beforeEach(() => {
    vi.restoreAllMocks();
    repo = new TaughtMaterialsRepository();
    schoolsRepo = new SchoolsRepository();
    subjectsRepo = new SubjectsRepository();
    gradesRepo = new GradesRepository();
    chaptersRepo = new ChaptersRepository();
    teachersRepo = new TeachersRepository();
    notifyLessonReady = vi
      .fn<(taughtMaterialId: string) => Promise<void>>()
      .mockResolvedValue(undefined);
    service = new TaughtMaterialsService(
      repo,
      schoolsRepo,
      subjectsRepo,
      gradesRepo,
      chaptersRepo,
      teachersRepo,
      notifyLessonReady,
    );

    vi.spyOn(schoolsRepo, 'findById').mockResolvedValue(school);
    vi.spyOn(subjectsRepo, 'findById').mockResolvedValue(subject);
    findGrade = vi.spyOn(gradesRepo, 'findById').mockResolvedValue(grade(ids.grade, 10));
    findGradeSubject = vi
      .spyOn(subjectsRepo, 'findGradeSubject')
      .mockResolvedValue(gradeSubject(ids.grade));
    findChapter = vi.spyOn(chaptersRepo, 'findById').mockResolvedValue(chapter);
    vi.spyOn(teachersRepo, 'findByUserId').mockResolvedValue(teacherProfile);
    teacherTeaches = vi.spyOn(repo, 'teacherTeaches').mockResolvedValue(true);
    findByTopicId = vi.spyOn(repo, 'findByTopicId').mockResolvedValue(null);
  });

  const input = (over: Record<string, unknown> = {}) => ({
    gradeId: ids.grade,
    subjectId: ids.subject,
    chapterId: ids.chapter,
    taughtMaterial: 'Today we learnt Ohm’s law: V = IR.',
    topicId: 'phy-10-ohms-law',
    ...over,
  });

  describe('create', () => {
    it("saves a teacher's material in their own school", async () => {
      const create = vi.spyOn(repo, 'create').mockResolvedValue(material());
      await expect(service.create(input(), teacher)).resolves.toEqual(material());
      expect(create).toHaveBeenCalledWith({
        topicId: 'phy-10-ohms-law',
        schoolId: ids.school,
        gradeId: ids.grade,
        subjectId: ids.subject,
        chapterId: ids.chapter,
        title: null,
        taughtMaterial: 'Today we learnt Ohm’s law: V = IR.',
        createdBy: ids.user,
      });
      expect(teacherTeaches).toHaveBeenCalledWith(ids.teacher, ids.grade, ids.subject);
    });

    it('stores the lesson title when given', async () => {
      const create = vi.spyOn(repo, 'create').mockResolvedValue(material());
      await service.create(input({ title: "Ohm's law" }), teacher);
      expect(create.mock.calls[0]?.[0]).toMatchObject({ title: "Ohm's law" });
    });

    it('generates a topic id when none is given', async () => {
      const create = vi.spyOn(repo, 'create').mockResolvedValue(material());
      await service.create(input({ topicId: undefined }), teacher);
      expect(create.mock.calls[0]?.[0].topicId).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('needs a school id from a super admin, and skips the assignment check', async () => {
      await expect(service.create(input(), superAdmin)).rejects.toThrow(
        new BadRequestError('schoolId is required'),
      );
      vi.spyOn(repo, 'create').mockResolvedValue(material());
      await service.create(input({ schoolId: ids.school }), superAdmin);
      expect(teacherTeaches).not.toHaveBeenCalled();
    });

    it("stops a teacher uploading for another school or a class they don't teach", async () => {
      await expect(service.create(input({ schoolId: ids.otherSchool }), teacher)).rejects.toThrow(
        ForbiddenError,
      );
      teacherTeaches.mockResolvedValue(false);
      await expect(service.create(input(), teacher)).rejects.toThrow(
        'Forbidden: You are not assigned to teach this subject in this grade',
      );
    });

    it('checks the grade, subject and chapter fit together', async () => {
      findGradeSubject.mockResolvedValueOnce(null);
      await expect(service.create(input(), teacher)).rejects.toThrow(
        new BadRequestError('Science is not taught in Grade 10 - A'),
      );
      findChapter.mockResolvedValueOnce({
        ...chapter,
        subjectId: ids.otherSchool,
      });
      await expect(service.create(input(), teacher)).rejects.toThrow(
        new BadRequestError('The chapter does not belong to Science'),
      );
      findGrade.mockResolvedValueOnce(grade(ids.grade, 10, ids.otherSchool));
      await expect(service.create(input(), teacher)).rejects.toThrow(
        new BadRequestError('The grade does not belong to this school'),
      );
      findChapter.mockResolvedValueOnce(null);
      await expect(service.create(input(), teacher)).rejects.toThrow(NotFoundError);
    });

    it('rejects a topic id that is already used, even in a race', async () => {
      findByTopicId.mockResolvedValueOnce(material());
      await expect(service.create(input(), teacher)).rejects.toThrow(ConflictError);
      vi.spyOn(repo, 'create').mockRejectedValue({ cause: { code: '23505' } });
      await expect(service.create(input(), teacher)).rejects.toThrow(
        'Taught material with topicId "phy-10-ohms-law" already exists',
      );
    });
  });

  describe('list', () => {
    const query = { chapterId: ids.chapter, limit: 50 };

    it('always limits a teacher to their own school', async () => {
      const list = vi.spyOn(repo, 'list').mockResolvedValue([]);
      await service.list(query, teacher);
      expect(list).toHaveBeenCalledWith({ ...query, schoolId: ids.school });
    });

    it("refuses a teacher asking for another school's materials", async () => {
      const list = vi.spyOn(repo, 'list');
      await expect(
        service.list({ ...query, schoolId: ids.otherSchool }, teacher),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(service.list(query, { ...teacher, schoolId: null })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect(list).not.toHaveBeenCalled();
    });

    it('lets a super admin pick any school or none', async () => {
      const list = vi.spyOn(repo, 'list').mockResolvedValue([]);
      await service.list({ ...query, schoolId: ids.otherSchool }, superAdmin);
      await service.list(query, superAdmin);
      expect(list.mock.calls.map(([f]) => f.schoolId)).toEqual([ids.otherSchool, undefined]);
    });
  });

  describe('getByTopicId', () => {
    it('returns the material to staff of its school and to super admins', async () => {
      findByTopicId.mockResolvedValue(material());
      await expect(service.getByTopicId('phy-10-ohms-law', teacher)).resolves.toEqual(material());
      await expect(service.getByTopicId('phy-10-ohms-law', superAdmin)).resolves.toEqual(
        material(),
      );
    });

    it('lets the AI service read a material from any school', async () => {
      findByTopicId.mockResolvedValue(material({ schoolId: ids.otherSchool }));
      await expect(service.getByTopicId('phy-10-ohms-law', aiService)).resolves.toMatchObject({
        schoolId: ids.otherSchool,
      });
    });

    it('hides other schools and missing topics', async () => {
      findByTopicId.mockResolvedValueOnce(material({ schoolId: ids.otherSchool }));
      await expect(service.getByTopicId('phy-10-ohms-law', teacher)).rejects.toThrow(
        ForbiddenError,
      );
      await expect(service.getByTopicId('nope', teacher)).rejects.toThrow(
        new NotFoundError('Taught material not found'),
      );
    });
  });

  describe('saveContent', () => {
    it('stores the notes or quiz JSON', async () => {
      findByTopicId.mockResolvedValue(material());
      const notes = {
        header: { title: 'Ohm’s law' },
        concepts: [{ title: 'Resistance', definition: 'Opposition to current.' }],
      };
      const save = vi.spyOn(repo, 'saveContent').mockResolvedValue(material({ notes }));
      const result = await service.saveContent(
        'phy-10-ohms-law',
        { type: 'notes', data: notes },
        aiService,
      );
      expect(result.notes).toEqual(notes);
      expect(save).toHaveBeenCalledWith(ids.material, 'notes', notes);
      expect(teacherTeaches).not.toHaveBeenCalled();
      // First notes for the lesson: students are told.
      expect(notifyLessonReady).toHaveBeenCalledWith(ids.material);
    });

    it('does not notify again when notes are replaced, or for a quiz', async () => {
      const notes = { header: { title: 'Ohm’s law' }, concepts: [{ title: 'Resistance' }] };
      vi.spyOn(repo, 'saveContent').mockResolvedValue(material({ notes }));
      findByTopicId.mockResolvedValue(material({ notes }));
      await service.saveContent('phy-10-ohms-law', { type: 'notes', data: notes }, aiService);
      findByTopicId.mockResolvedValue(material());
      const quiz = [{ type: 'true_false', question_text: 'V = IR?' }];
      await service.saveContent('phy-10-ohms-law', { type: 'quiz', data: quiz }, aiService);
      expect(notifyLessonReady).not.toHaveBeenCalled();
    });

    it('still saves when the push cannot be queued', async () => {
      notifyLessonReady.mockRejectedValue(new Error('redis down'));
      findByTopicId.mockResolvedValue(material());
      const notes = { header: { title: 'Ohm’s law' }, concepts: [{ title: 'Resistance' }] };
      vi.spyOn(repo, 'saveContent').mockResolvedValue(material({ notes }));
      await expect(
        service.saveContent('phy-10-ohms-law', { type: 'notes', data: notes }, aiService),
      ).resolves.toMatchObject({ notes });
    });

    it('is only for the AI service, not teachers or super admins', async () => {
      findByTopicId.mockResolvedValue(material());
      for (const caller of [teacher, superAdmin]) {
        await expect(
          service.saveContent('phy-10-ohms-law', { type: 'quiz', data: [] }, caller),
        ).rejects.toThrow('Forbidden: Only the AI service can store notes and quizzes');
      }
    });

    it('404s for a missing topic', async () => {
      const quiz = [{ type: 'true_false', question_text: 'V = IR?' }];
      await expect(
        service.saveContent('nope', { type: 'quiz', data: quiz }, aiService),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects notes or quizzes the student app could not show', async () => {
      findByTopicId.mockResolvedValue(material());
      const save = vi.spyOn(repo, 'saveContent');
      await expect(
        service.saveContent('phy-10-ohms-law', { type: 'quiz', data: [] }, aiService),
      ).rejects.toThrow('quiz must contain at least one question');
      await expect(
        service.saveContent(
          'phy-10-ohms-law',
          { type: 'notes', data: { sections: [] } },
          aiService,
        ),
      ).rejects.toThrow('notes must be structured notes');
      expect(save).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('soft-deletes the material', async () => {
      findByTopicId.mockResolvedValue(material());
      const softDelete = vi.spyOn(repo, 'softDelete').mockResolvedValue(true);
      await service.remove('phy-10-ohms-law', teacher);
      expect(softDelete).toHaveBeenCalledWith(ids.material);
    });

    it('404s for a missing topic', async () => {
      await expect(service.remove('nope', superAdmin)).rejects.toThrow(NotFoundError);
    });
  });
});
