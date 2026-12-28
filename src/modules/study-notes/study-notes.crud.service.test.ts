import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StudyNotesService } from './study-notes.service.js';
import { StudyNotesRepository } from './study-notes.repository.js';
import { StudyNotesGenerator } from './study-notes.generator.js';
import { ChaptersRepository } from '../chapters/chapters.repository.js';
import { MaterialsRepository } from '../chapters/materials/materials.repository.js';
import { NotesRepository } from '../chapters/notes/notes.repository.js';
import { SubjectsRepository } from '../subjects/subjects.repository.js';
import { TeachersRepository } from '../teachers/teachers.repository.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { ChapterNote } from '../../db/schema/chapter-notes.js';
import type { Teacher } from '../../db/schema/teachers.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/app-error.js';

describe('StudyNotesService CRUD', () => {
  const schoolId = '11111111-1111-4111-a111-111111111111';
  const otherSchoolId = '22222222-2222-4222-a222-222222222222';
  const chapterId = '33333333-3333-4333-a333-333333333333';
  const teacherId = '55555555-5555-4555-a555-555555555555';
  const userId = '66666666-6666-4666-a666-666666666666';
  const noteId = '88888888-8888-4888-a888-888888888888';

  const note = (overrides: Partial<ChapterNote> = {}): ChapterNote => ({
    id: noteId,
    schoolId,
    chapterId,
    subjectId: '44444444-4444-4444-a444-444444444444',
    teacherId,
    title: 'Study Notes: Photosynthesis',
    content: '## 📘 Photosynthesis',
    noteType: 'study_guide',
    fileUrl: null,
    fileName: null,
    fileSize: null,
    mimeType: 'text/markdown',
    isPublished: false,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    deletedAt: null,
    ...overrides,
  });

  const mockTeacher = { id: teacherId, schoolId, userId } as Teacher;

  let repo: StudyNotesRepository;
  let teachersRepo: TeachersRepository;
  let service: StudyNotesService;

  beforeEach(() => {
    vi.restoreAllMocks();
    repo = new StudyNotesRepository();
    teachersRepo = new TeachersRepository();
    service = new StudyNotesService(
      new ChaptersRepository(),
      new SubjectsRepository(),
      new MaterialsRepository(),
      new NotesRepository(),
      teachersRepo,
      new StudyNotesGenerator(),
      repo,
    );
    vi.spyOn(teachersRepo, 'findByUserId').mockResolvedValue(mockTeacher);
  });

  describe('listStudyNotes', () => {
    it('scopes non-super_admin callers to their school', async () => {
      const list = vi.spyOn(repo, 'list').mockResolvedValue([note()]);

      const result = await service.listStudyNotes(
        { limit: 20, schoolId: otherSchoolId, chapterId },
        userId,
        schoolId,
        'teacher',
      );

      expect(list).toHaveBeenCalledWith(
        expect.objectContaining({ schoolId, chapterId }),
        20,
        undefined,
      );
      expect(result.data).toHaveLength(1);
      expect(result.pageInfo.hasMore).toBe(false);
    });

    it('lets super_admin filter by any school', async () => {
      const list = vi.spyOn(repo, 'list').mockResolvedValue([]);
      await service.listStudyNotes({ schoolId: otherSchoolId }, userId, null, 'super_admin');
      expect(list).toHaveBeenCalledWith(
        expect.objectContaining({ schoolId: otherSchoolId }),
        expect.any(Number),
        undefined,
      );
    });

    it('forces isPublished=true for students', async () => {
      const list = vi.spyOn(repo, 'list').mockResolvedValue([]);
      await service.listStudyNotes({ isPublished: false }, userId, schoolId, 'student');
      expect(list).toHaveBeenCalledWith(
        expect.objectContaining({ isPublished: true }),
        expect.any(Number),
        undefined,
      );
    });

    it('filters by the calling teacher when mine=true', async () => {
      const list = vi.spyOn(repo, 'list').mockResolvedValue([]);
      await service.listStudyNotes({ mine: true }, userId, schoolId, 'teacher');
      expect(list).toHaveBeenCalledWith(
        expect.objectContaining({ teacherId }),
        expect.any(Number),
        undefined,
      );
    });

    it('returns a next cursor when more rows exist', async () => {
      vi.spyOn(repo, 'list').mockResolvedValue([note(), note({ id: 'x' }), note({ id: 'y' })]);
      const result = await service.listStudyNotes({ limit: 2 }, userId, schoolId, 'admin');
      expect(result.data).toHaveLength(2);
      expect(result.pageInfo.hasMore).toBe(true);
      expect(result.pageInfo.nextCursor).toBe(
        encodeCursor({ createdAt: note().createdAt, id: 'x' }),
      );
    });

    it('decodes a valid cursor', async () => {
      const list = vi.spyOn(repo, 'list').mockResolvedValue([]);
      const createdAt = new Date('2026-01-01T00:00:00Z');
      await service.listStudyNotes(
        { cursor: encodeCursor({ createdAt, id: noteId }) },
        userId,
        schoolId,
        'admin',
      );
      expect(list).toHaveBeenCalledWith(expect.anything(), expect.any(Number), {
        createdAt,
        id: noteId,
      });
    });

    it('rejects an invalid cursor', async () => {
      await expect(
        service.listStudyNotes({ cursor: 'garbage' }, userId, schoolId, 'admin'),
      ).rejects.toThrow(BadRequestError);
    });

    it('rejects non-super_admin callers without a school', async () => {
      await expect(service.listStudyNotes({}, userId, null, 'admin')).rejects.toThrow(
        ForbiddenError,
      );
    });
  });

  describe('getStudyNoteById', () => {
    it('returns a note in the caller school', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      await expect(service.getStudyNoteById(noteId, schoolId, 'teacher')).resolves.toMatchObject({
        id: noteId,
      });
    });

    it('throws NotFound when missing', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(null);
      await expect(service.getStudyNoteById(noteId, schoolId, 'admin')).rejects.toThrow(
        NotFoundError,
      );
    });

    it('forbids access across schools', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      await expect(service.getStudyNoteById(noteId, otherSchoolId, 'admin')).rejects.toThrow(
        ForbiddenError,
      );
    });

    it('hides unpublished notes from students', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note({ isPublished: false }));
      await expect(service.getStudyNoteById(noteId, schoolId, 'student')).rejects.toThrow(
        NotFoundError,
      );
    });

    it('shows published notes to students', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note({ isPublished: true }));
      await expect(service.getStudyNoteById(noteId, schoolId, 'student')).resolves.toBeDefined();
    });
  });

  describe('updateStudyNote', () => {
    it('lets the authoring teacher update', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      const update = vi.spyOn(repo, 'update').mockResolvedValue(note({ isPublished: true }));

      const result = await service.updateStudyNote(
        noteId,
        { isPublished: true },
        userId,
        schoolId,
        'teacher',
      );

      expect(update).toHaveBeenCalledWith(noteId, { isPublished: true });
      expect(result.isPublished).toBe(true);
    });

    it('forbids a teacher who did not generate the note', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(
        note({ teacherId: '99999999-9999-4999-a999-999999999999' }),
      );
      await expect(
        service.updateStudyNote(noteId, { title: 'x' }, userId, schoolId, 'teacher'),
      ).rejects.toThrow(ForbiddenError);
    });

    it('lets a school admin update any note in the school', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note({ teacherId: 'someone-else' }));
      vi.spyOn(repo, 'update').mockResolvedValue(note());
      await expect(
        service.updateStudyNote(noteId, { title: 'x' }, userId, schoolId, 'admin'),
      ).resolves.toBeDefined();
    });

    it('forbids an admin from another school', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      await expect(
        service.updateStudyNote(noteId, { title: 'x' }, userId, otherSchoolId, 'admin'),
      ).rejects.toThrow(ForbiddenError);
    });

    it('forbids roles without edit rights', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      await expect(
        service.updateStudyNote(noteId, { title: 'x' }, userId, schoolId, 'principal'),
      ).rejects.toThrow(ForbiddenError);
    });

    it('throws NotFound when the update affects no row', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      vi.spyOn(repo, 'update').mockResolvedValue(null);
      await expect(
        service.updateStudyNote(noteId, { title: 'x' }, userId, schoolId, 'super_admin'),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws NotFound when the teacher profile is missing', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      vi.spyOn(teachersRepo, 'findByUserId').mockResolvedValue(null);
      await expect(
        service.updateStudyNote(noteId, { title: 'x' }, userId, schoolId, 'teacher'),
      ).rejects.toThrow(NotFoundError);
    });
  });

  describe('deleteStudyNote', () => {
    it('soft-deletes for the authoring teacher', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      const softDelete = vi.spyOn(repo, 'softDelete').mockResolvedValue(true);
      await service.deleteStudyNote(noteId, userId, schoolId, 'teacher');
      expect(softDelete).toHaveBeenCalledWith(noteId);
    });

    it('forbids a teacher who did not generate the note', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note({ teacherId: 'someone-else' }));
      const softDelete = vi.spyOn(repo, 'softDelete');
      await expect(service.deleteStudyNote(noteId, userId, schoolId, 'teacher')).rejects.toThrow(
        ForbiddenError,
      );
      expect(softDelete).not.toHaveBeenCalled();
    });

    it('throws NotFound when already deleted', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      vi.spyOn(repo, 'softDelete').mockResolvedValue(false);
      await expect(service.deleteStudyNote(noteId, userId, schoolId, 'admin')).rejects.toThrow(
        NotFoundError,
      );
    });

    it('requires a user id for teachers', async () => {
      vi.spyOn(repo, 'findById').mockResolvedValue(note());
      await expect(service.deleteStudyNote(noteId, undefined, schoolId, 'teacher')).rejects.toThrow(
        ForbiddenError,
      );
    });
  });
});
