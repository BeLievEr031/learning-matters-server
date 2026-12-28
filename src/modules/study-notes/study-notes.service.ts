import fs from 'node:fs/promises';
import path from 'node:path';
import { chaptersRepository, type ChaptersRepository } from '../chapters/chapters.repository.js';
import {
  materialsRepository,
  type MaterialsRepository,
} from '../chapters/materials/materials.repository.js';
import { notesRepository, type NotesRepository } from '../chapters/notes/notes.repository.js';
import { subjectsRepository, type SubjectsRepository } from '../subjects/subjects.repository.js';
import { teachersRepository, type TeachersRepository } from '../teachers/teachers.repository.js';
import {
  studyNotesGenerator,
  GEMINI_SUPPORTED_MIME_TYPES,
  type StudyNotesGenerator,
  type StudyNotesAttachment,
} from './study-notes.generator.js';
import { renderStudyNotesPrompt } from './study-notes.prompt.js';
import {
  studyNotesRepository,
  type StudyNotesRepository,
  type ListStudyNotesFilters,
} from './study-notes.repository.js';
import type {
  GenerateStudyNotesInput,
  ListStudyNotesQuery,
  UpdateStudyNoteInput,
} from './study-notes.schemas.js';
import type { ChapterNote } from '../../db/schema/chapter-notes.js';
import type { UserRole } from '../../db/schema/users.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/app-error.js';
import { logger } from '../../lib/logger.js';
import {
  buildPaginatedResponse,
  decodeCursor,
  DEFAULT_PAGE_SIZE,
  type PaginatedResult,
} from '../../lib/pagination.js';

const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads');

const ATTACHED_MATERIAL_PLACEHOLDER =
  '(The teacher material is attached to this message as a file. Read all of it, including any images, diagrams, tables and handwriting.)';

const UNSUPPORTED_TYPE_MESSAGE =
  'This material type cannot be read by the AI. Please upload a PDF or an image (PNG, JPEG, WEBP), or paste the material as text.';

export class StudyNotesService {
  constructor(
    private readonly chaptersRepo: ChaptersRepository = chaptersRepository,
    private readonly subjectsRepo: SubjectsRepository = subjectsRepository,
    private readonly materialsRepo: MaterialsRepository = materialsRepository,
    private readonly notesRepo: NotesRepository = notesRepository,
    private readonly teachersRepo: TeachersRepository = teachersRepository,
    private readonly generator: StudyNotesGenerator = studyNotesGenerator,
    private readonly studyNotesRepo: StudyNotesRepository = studyNotesRepository,
  ) {}

  /**
   * Lists study notes. Non-super_admin callers are scoped to their own school;
   * students only see published notes.
   */
  async listStudyNotes(
    query: Partial<ListStudyNotesQuery>,
    callerUserId: string | undefined,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<PaginatedResult<ChapterNote>> {
    const filters: ListStudyNotesFilters = {
      chapterId: query.chapterId,
      subjectId: query.subjectId,
      isPublished: query.isPublished,
      search: query.search,
    };

    if (callerRole === 'super_admin') {
      filters.schoolId = query.schoolId;
    } else {
      if (!callerSchoolId) {
        throw new ForbiddenError('Forbidden: No school associated with this account');
      }
      filters.schoolId = callerSchoolId;
    }

    if (callerRole === 'student') {
      filters.isPublished = true;
    }

    if (query.mine) {
      filters.teacherId = (await this.requireTeacher(callerUserId)).id;
    }

    let cursor;
    if (query.cursor) {
      cursor = decodeCursor(query.cursor);
      if (!cursor) {
        throw new BadRequestError('Invalid cursor');
      }
    }

    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const rows = await this.studyNotesRepo.list(filters, limit, cursor);

    return buildPaginatedResponse(rows, limit, (note) => ({
      createdAt: note.createdAt,
      id: note.id,
    }));
  }

  async getStudyNoteById(
    id: string,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<ChapterNote> {
    const note = await this.findAccessibleNote(id, callerSchoolId, callerRole);
    // Unpublished drafts are invisible to students.
    if (callerRole === 'student' && !note.isPublished) {
      throw new NotFoundError('Study note not found');
    }
    return note;
  }

  async updateStudyNote(
    id: string,
    input: UpdateStudyNoteInput,
    callerUserId: string | undefined,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<ChapterNote> {
    const note = await this.findAccessibleNote(id, callerSchoolId, callerRole);
    await this.assertCanModify(note, callerUserId, callerRole, 'edit');

    const updated = await this.studyNotesRepo.update(id, input);
    if (!updated) {
      throw new NotFoundError('Study note not found');
    }
    return updated;
  }

  async deleteStudyNote(
    id: string,
    callerUserId: string | undefined,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<void> {
    const note = await this.findAccessibleNote(id, callerSchoolId, callerRole);
    await this.assertCanModify(note, callerUserId, callerRole, 'delete');

    const deleted = await this.studyNotesRepo.softDelete(id);
    if (!deleted) {
      throw new NotFoundError('Study note not found');
    }
  }

  private async findAccessibleNote(
    id: string,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<ChapterNote> {
    const note = await this.studyNotesRepo.findById(id);
    if (!note) {
      throw new NotFoundError('Study note not found');
    }
    if (callerRole !== 'super_admin' && note.schoolId !== callerSchoolId) {
      throw new ForbiddenError('Forbidden: Cannot access study notes from another school');
    }
    return note;
  }

  /** Teachers may only modify notes they generated; admins/super_admins may modify any in scope. */
  private async assertCanModify(
    note: ChapterNote,
    callerUserId: string | undefined,
    callerRole: UserRole | undefined,
    action: 'edit' | 'delete',
  ): Promise<void> {
    if (callerRole === 'super_admin' || callerRole === 'admin') {
      return;
    }
    if (callerRole !== 'teacher') {
      throw new ForbiddenError(`Forbidden: You cannot ${action} study notes`);
    }
    const teacher = await this.requireTeacher(callerUserId);
    if (note.teacherId !== teacher.id) {
      throw new ForbiddenError(`Forbidden: You can only ${action} study notes that you generated`);
    }
  }

  private async requireTeacher(callerUserId: string | undefined) {
    if (!callerUserId) {
      throw new ForbiddenError('Teacher user ID is required');
    }
    const teacher = await this.teachersRepo.findByUserId(callerUserId);
    if (!teacher) {
      throw new NotFoundError('Teacher profile not found for this account');
    }
    return teacher;
  }

  /**
   * Generates AI study notes from a teacher's material and stores them as a
   * `study_guide` chapter note. Only teachers assigned to the chapter's subject may call this.
   */
  async generateStudyNotes(
    input: GenerateStudyNotesInput,
    file: Express.Multer.File | undefined,
    callerUserId: string | undefined,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<ChapterNote> {
    try {
      return await this.generate(input, file, callerUserId, callerSchoolId, callerRole);
    } finally {
      // A file uploaded just for generation is not kept as a chapter material.
      if (file) {
        await fs.unlink(file.path).catch((err: unknown) => {
          logger.warn({ err, file: file.path }, 'Failed to remove temporary study notes upload');
        });
      }
    }
  }

  private async generate(
    input: GenerateStudyNotesInput,
    file: Express.Multer.File | undefined,
    callerUserId: string | undefined,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<ChapterNote> {
    if (callerRole !== 'teacher') {
      throw new ForbiddenError('Forbidden: Only teachers can generate study notes');
    }
    if (!callerUserId) {
      throw new ForbiddenError('Teacher user ID is required');
    }

    const sourceCount = [input.materialId, input.materialText, file].filter(Boolean).length;
    if (sourceCount !== 1) {
      throw new BadRequestError(
        'Provide exactly one material source: materialId, an uploaded file, or materialText',
      );
    }

    const chapter = await this.chaptersRepo.findById(input.chapterId);
    if (!chapter) {
      throw new NotFoundError('Chapter not found');
    }
    if (chapter.schoolId !== callerSchoolId) {
      throw new ForbiddenError('Forbidden: Cannot generate notes for chapters in another school');
    }

    const teacher = await this.teachersRepo.findByUserId(callerUserId);
    if (!teacher) {
      throw new NotFoundError('Teacher profile not found for this account');
    }
    const hasAssignment = await this.teachersRepo.hasTeacherSubjectAssignment(
      teacher.id,
      chapter.subjectId,
    );
    if (!hasAssignment) {
      throw new ForbiddenError(
        'Forbidden: You are not assigned to teach the subject of this chapter',
      );
    }

    const subject = await this.subjectsRepo.findById(chapter.subjectId);
    if (!subject) {
      throw new NotFoundError('Subject not found');
    }

    const { attachment, uploadedContent } = await this.resolveMaterial(input, file, chapter.id);
    const topic = input.topic ?? chapter.title;

    const prompt = renderStudyNotesPrompt({
      subject: subject.name,
      topic,
      gradeLevel: input.gradeLevel,
      ageRange: input.ageRange ?? 'appropriate for the grade level',
      region: input.region,
      language: input.language,
      depth: input.depth,
      uploadedContent,
    });

    const markdown = await this.generator.generate({ prompt, attachment });

    return this.notesRepo.create({
      schoolId: chapter.schoolId,
      chapterId: chapter.id,
      subjectId: chapter.subjectId,
      teacherId: teacher.id,
      title: input.title ?? `Study Notes: ${topic}`,
      content: markdown,
      noteType: 'study_guide',
      mimeType: 'text/markdown',
      isPublished: input.isPublished,
    });
  }

  private async resolveMaterial(
    input: GenerateStudyNotesInput,
    file: Express.Multer.File | undefined,
    chapterId: string,
  ): Promise<{ attachment?: StudyNotesAttachment; uploadedContent: string }> {
    if (input.materialText) {
      return { uploadedContent: input.materialText };
    }

    if (file) {
      if (!GEMINI_SUPPORTED_MIME_TYPES.has(file.mimetype)) {
        throw new BadRequestError(UNSUPPORTED_TYPE_MESSAGE);
      }
      return {
        attachment: { path: file.path, mimeType: file.mimetype, size: file.size },
        uploadedContent: ATTACHED_MATERIAL_PLACEHOLDER,
      };
    }

    const material = input.materialId ? await this.materialsRepo.findById(input.materialId) : null;
    if (material?.chapterId !== chapterId) {
      throw new NotFoundError('Material not found');
    }
    if (!material.fileUrl) {
      throw new BadRequestError(
        'This material has no uploaded file (links cannot be used). Upload a file or paste the material as text.',
      );
    }
    const mimeType = material.mimeType ?? '';
    if (!GEMINI_SUPPORTED_MIME_TYPES.has(mimeType)) {
      throw new BadRequestError(UNSUPPORTED_TYPE_MESSAGE);
    }

    // fileUrl is stored as "/uploads/<filename>"; basename() prevents path traversal.
    const filePath = path.join(UPLOAD_ROOT, path.basename(material.fileUrl));
    const stat = await fs.stat(filePath).catch(() => null);
    if (!stat?.isFile()) {
      throw new NotFoundError('Material file not found on server');
    }

    return {
      attachment: { path: filePath, mimeType, size: stat.size },
      uploadedContent: ATTACHED_MATERIAL_PLACEHOLDER,
    };
  }
}

export const studyNotesService = new StudyNotesService();
