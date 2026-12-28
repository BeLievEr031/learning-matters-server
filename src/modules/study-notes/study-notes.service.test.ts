import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { StudyNotesService } from './study-notes.service.js';
import { StudyNotesGenerator } from './study-notes.generator.js';
import { renderStudyNotesPrompt } from './study-notes.prompt.js';
import { generateStudyNotesSchema } from './study-notes.schemas.js';
import { ChaptersRepository } from '../chapters/chapters.repository.js';
import { MaterialsRepository } from '../chapters/materials/materials.repository.js';
import { NotesRepository } from '../chapters/notes/notes.repository.js';
import { SubjectsRepository } from '../subjects/subjects.repository.js';
import { TeachersRepository } from '../teachers/teachers.repository.js';
import type { Chapter } from '../../db/schema/chapters.js';
import type { ChapterMaterial } from '../../db/schema/chapter-materials.js';
import type { ChapterNote } from '../../db/schema/chapter-notes.js';
import type { Subject } from '../../db/schema/subjects.js';
import type { Teacher } from '../../db/schema/teachers.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/app-error.js';

describe('StudyNotesService', () => {
  const schoolId = '11111111-1111-4111-a111-111111111111';
  const otherSchoolId = '22222222-2222-4222-a222-222222222222';
  const chapterId = '33333333-3333-4333-a333-333333333333';
  const subjectId = '44444444-4444-4444-a444-444444444444';
  const teacherId = '55555555-5555-4555-a555-555555555555';
  const userId = '66666666-6666-4666-a666-666666666666';
  const materialId = '77777777-7777-4777-a777-777777777777';

  const mockChapter: Chapter = {
    id: chapterId,
    schoolId,
    subjectId,
    chapterNumber: 1,
    title: 'Photosynthesis',
    description: null,
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const mockSubject: Subject = {
    id: subjectId,
    schoolId,
    name: 'Science',
    code: 'SCI',
    description: null,
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const mockTeacher: Teacher = {
    id: teacherId,
    schoolId,
    userId,
    employeeId: 'EMP-001',
    firstName: 'Asha',
    lastName: 'Rao',
    email: 'asha@school.edu',
    phone: null,
    joiningDate: null,
    qualification: null,
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const mockNote: ChapterNote = {
    id: '88888888-8888-4888-a888-888888888888',
    schoolId,
    chapterId,
    subjectId,
    teacherId,
    title: 'Study Notes: Photosynthesis',
    content: '## 📘 Photosynthesis',
    noteType: 'study_guide',
    fileUrl: null,
    fileName: null,
    fileSize: null,
    mimeType: 'text/markdown',
    isPublished: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const baseInput = generateStudyNotesSchema.parse({
    chapterId,
    gradeLevel: 'Class 7',
    materialText: 'Plants make food using sunlight, water and carbon dioxide.',
  });

  let chaptersRepo: ChaptersRepository;
  let subjectsRepo: SubjectsRepository;
  let materialsRepo: MaterialsRepository;
  let notesRepo: NotesRepository;
  let teachersRepo: TeachersRepository;
  let generator: StudyNotesGenerator;
  let service: StudyNotesService;

  beforeEach(() => {
    chaptersRepo = new ChaptersRepository();
    subjectsRepo = new SubjectsRepository();
    materialsRepo = new MaterialsRepository();
    notesRepo = new NotesRepository();
    teachersRepo = new TeachersRepository();
    generator = new StudyNotesGenerator();
    service = new StudyNotesService(
      chaptersRepo,
      subjectsRepo,
      materialsRepo,
      notesRepo,
      teachersRepo,
      generator,
    );

    vi.spyOn(chaptersRepo, 'findById').mockResolvedValue(mockChapter);
    vi.spyOn(subjectsRepo, 'findById').mockResolvedValue(mockSubject);
    vi.spyOn(teachersRepo, 'findByUserId').mockResolvedValue(mockTeacher);
    vi.spyOn(teachersRepo, 'hasTeacherSubjectAssignment').mockResolvedValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('generates notes from pasted text and saves an unpublished study_guide', async () => {
    const genSpy = vi.spyOn(generator, 'generate').mockResolvedValue('## 📘 Photosynthesis');
    const createSpy = vi.spyOn(notesRepo, 'create').mockResolvedValue(mockNote);

    const result = await service.generateStudyNotes(
      baseInput,
      undefined,
      userId,
      schoolId,
      'teacher',
    );

    expect(result).toEqual(mockNote);
    const call = genSpy.mock.calls[0]?.[0];
    expect(call?.attachment).toBeUndefined();
    expect(call?.prompt).toContain('Subject: Science');
    expect(call?.prompt).toContain('Topic / Chapter (if provided): Photosynthesis');
    expect(call?.prompt).toContain('Plants make food using sunlight');
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        teacherId,
        noteType: 'study_guide',
        content: '## 📘 Photosynthesis',
        title: 'Study Notes: Photosynthesis',
        isPublished: false,
      }),
    );
  });

  it('attaches an existing PDF chapter material', async () => {
    const uploadDir = path.resolve(process.cwd(), 'uploads');
    fs.mkdirSync(uploadDir, { recursive: true });
    const fileName = `study-notes-test-${Date.now().toString()}.pdf`;
    const filePath = path.join(uploadDir, fileName);
    fs.writeFileSync(filePath, '%PDF-1.4 test');

    const material: ChapterMaterial = {
      id: materialId,
      schoolId,
      chapterId,
      subjectId,
      teacherId,
      title: 'Slides',
      description: null,
      materialType: 'document',
      fileUrl: `/uploads/${fileName}`,
      fileName: 'slides.pdf',
      fileSize: 13,
      mimeType: 'application/pdf',
      externalUrl: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };
    vi.spyOn(materialsRepo, 'findById').mockResolvedValue(material);
    const genSpy = vi.spyOn(generator, 'generate').mockResolvedValue('notes');
    vi.spyOn(notesRepo, 'create').mockResolvedValue(mockNote);

    try {
      await service.generateStudyNotes(
        { ...baseInput, materialText: undefined, materialId },
        undefined,
        userId,
        schoolId,
        'teacher',
      );
      expect(genSpy.mock.calls[0]?.[0].attachment).toEqual({
        path: filePath,
        mimeType: 'application/pdf',
        size: 13,
      });
    } finally {
      fs.unlinkSync(filePath);
    }
  });

  it('rejects non-teacher roles', async () => {
    await expect(
      service.generateStudyNotes(baseInput, undefined, userId, schoolId, 'admin'),
    ).rejects.toThrow(ForbiddenError);
  });

  it('rejects when no source or multiple sources are given', async () => {
    await expect(
      service.generateStudyNotes(
        { ...baseInput, materialText: undefined },
        undefined,
        userId,
        schoolId,
        'teacher',
      ),
    ).rejects.toThrow(BadRequestError);
    await expect(
      service.generateStudyNotes(
        { ...baseInput, materialId },
        undefined,
        userId,
        schoolId,
        'teacher',
      ),
    ).rejects.toThrow(BadRequestError);
  });

  it('rejects chapters from another school', async () => {
    await expect(
      service.generateStudyNotes(baseInput, undefined, userId, otherSchoolId, 'teacher'),
    ).rejects.toThrow(ForbiddenError);
  });

  it('rejects teachers not assigned to the subject', async () => {
    vi.spyOn(teachersRepo, 'hasTeacherSubjectAssignment').mockResolvedValue(false);
    await expect(
      service.generateStudyNotes(baseInput, undefined, userId, schoolId, 'teacher'),
    ).rejects.toThrow(ForbiddenError);
  });

  it('returns 404 for a material in a different chapter', async () => {
    vi.spyOn(materialsRepo, 'findById').mockResolvedValue({
      chapterId: '99999999-9999-4999-a999-999999999999',
    } as ChapterMaterial);
    await expect(
      service.generateStudyNotes(
        { ...baseInput, materialText: undefined, materialId },
        undefined,
        userId,
        schoolId,
        'teacher',
      ),
    ).rejects.toThrow(NotFoundError);
  });

  it('rejects Word/PowerPoint materials the AI cannot read', async () => {
    vi.spyOn(materialsRepo, 'findById').mockResolvedValue({
      chapterId,
      fileUrl: '/uploads/a.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    } as ChapterMaterial);
    await expect(
      service.generateStudyNotes(
        { ...baseInput, materialText: undefined, materialId },
        undefined,
        userId,
        schoolId,
        'teacher',
      ),
    ).rejects.toThrow(BadRequestError);
  });

  it('removes a file uploaded with the request after generation', async () => {
    const tmpPath = path.resolve(process.cwd(), 'uploads', `tmp-${Date.now().toString()}.png`);
    fs.mkdirSync(path.dirname(tmpPath), { recursive: true });
    fs.writeFileSync(tmpPath, 'png');
    vi.spyOn(generator, 'generate').mockResolvedValue('notes');
    vi.spyOn(notesRepo, 'create').mockResolvedValue(mockNote);

    await service.generateStudyNotes(
      { ...baseInput, materialText: undefined },
      { path: tmpPath, mimetype: 'image/png', size: 3 } as Express.Multer.File,
      userId,
      schoolId,
      'teacher',
    );

    expect(fs.existsSync(tmpPath)).toBe(false);
  });
});

describe('renderStudyNotesPrompt', () => {
  it('fills known placeholders once and keeps output placeholders', () => {
    const out = renderStudyNotesPrompt(
      {
        subject: 'Maths',
        topic: 'Fractions',
        gradeLevel: 'Class 5',
        ageRange: '10-11',
        region: 'India',
        language: 'Hindi',
        depth: 'detailed',
        uploadedContent: 'literal {region} text',
      },
      '{subject}|{grade_level}|{depth}|{uploaded_content}|{Topic Title}',
    );
    expect(out).toBe('Maths|Class 5|detailed|literal {region} text|{Topic Title}');
  });

  it('loads the real template file', () => {
    const out = renderStudyNotesPrompt({
      subject: 'Maths',
      topic: 'Fractions',
      gradeLevel: 'Class 5',
      ageRange: '10-11',
      region: 'India',
      language: 'English',
      depth: 'standard',
      uploadedContent: 'MATERIAL',
    });
    expect(out).toContain('<teacher_material>\nMATERIAL\n</teacher_material>');
    expect(out).not.toContain('{grade_level}');
  });
});
