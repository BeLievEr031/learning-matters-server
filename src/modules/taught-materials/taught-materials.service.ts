import { randomUUID } from 'node:crypto';
import {
  taughtMaterialsRepository,
  type TaughtMaterialSummary,
  type TaughtMaterialsRepository,
} from './taught-materials.repository.js';
import { schoolsRepository, type SchoolsRepository } from '../schools/schools.repository.js';
import { subjectsRepository, type SubjectsRepository } from '../subjects/subjects.repository.js';
import { gradesRepository, type GradesRepository } from '../grades/grades.repository.js';
import { chaptersRepository, type ChaptersRepository } from '../chapters/chapters.repository.js';
import { teachersRepository, type TeachersRepository } from '../teachers/teachers.repository.js';
import type { TaughtMaterial } from '../../db/schema/taught-materials.js';
import type { UserRole } from '../../db/schema/users.js';
import type {
  CreateTaughtMaterialInput,
  ListTaughtMaterialsQuery,
  SaveTaughtContentInput,
} from './taught-materials.schemas.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/app-error.js';
import { validateTaughtContent } from './taught-content.contract.js';
import { enqueueLessonReady } from '../../jobs/push.queue.js';
import { logger } from '../../lib/logger.js';

/** Who is calling, from the access token. */
export interface Caller {
  userId: string | undefined;
  role: UserRole | undefined;
  schoolId: string | null | undefined;
  /** A backend service (the AI notes/quiz service) authenticated by its key. */
  isService?: boolean;
}

const isTeacher = (role: UserRole | undefined) => role === 'teacher' || role === 'class_teacher';

/** Postgres unique violation (the topic id was taken between the check and the insert). */
function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown) => (e as { code?: unknown } | null)?.code;
  return code(err) === '23505' || code((err as { cause?: unknown } | null)?.cause) === '23505';
}

export class TaughtMaterialsService {
  constructor(
    private readonly repo: TaughtMaterialsRepository = taughtMaterialsRepository,
    private readonly schoolsRepo: SchoolsRepository = schoolsRepository,
    private readonly subjectsRepo: SubjectsRepository = subjectsRepository,
    private readonly gradesRepo: GradesRepository = gradesRepository,
    private readonly chaptersRepo: ChaptersRepository = chaptersRepository,
    private readonly teachersRepo: TeachersRepository = teachersRepository,
    /** Tells students when a lesson's notes are ready (push job). */
    private readonly notifyLessonReady: (
      taughtMaterialId: string,
    ) => Promise<void> = enqueueLessonReady,
  ) {}

  /**
   * Saves what a teacher taught. The grade, subject and chapter must belong to
   * the school and fit together (the subject is taught in the grade, the
   * chapter is in the subject); a teacher must be assigned to that grade and subject.
   */
  async create(input: CreateTaughtMaterialInput, caller: Caller): Promise<TaughtMaterial> {
    const schoolId = await this.resolveSchool(input.schoolId, caller);
    await this.assertGradeSubjectChapter(schoolId, input.gradeId, input.subjectId, input.chapterId);
    await this.assertTeacherTeaches(caller, input.gradeId, input.subjectId);

    const topicId = input.topicId ?? randomUUID();
    if (await this.repo.findByTopicId(topicId)) {
      throw new ConflictError(`Taught material with topicId "${topicId}" already exists`);
    }
    try {
      return await this.repo.create({
        topicId,
        schoolId,
        gradeId: input.gradeId,
        subjectId: input.subjectId,
        chapterId: input.chapterId,
        title: input.title ?? null,
        taughtMaterial: input.taughtMaterial,
        createdBy: caller.userId ?? null,
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError(`Taught material with topicId "${topicId}" already exists`);
      }
      throw err;
    }
  }

  /**
   * Materials of one school, newest first, without the full text, notes or
   * quiz (fetch one by topic id for those). Teachers see their own school;
   * a super admin may pick any school or leave it out.
   */
  async list(query: ListTaughtMaterialsQuery, caller: Caller): Promise<TaughtMaterialSummary[]> {
    let schoolId = query.schoolId;
    if (caller.role !== 'super_admin') {
      if (!caller.schoolId) throw new ForbiddenError('Forbidden: No school context');
      if (schoolId && schoolId !== caller.schoolId) {
        throw new ForbiddenError('Forbidden: You can only list materials of your own school');
      }
      schoolId = caller.schoolId;
    }
    return this.repo.list({ ...query, schoolId });
  }

  /** One material by topic id (staff of its school, super_admin, or the AI service). */
  async getByTopicId(topicId: string, caller: Caller): Promise<TaughtMaterial> {
    const material = await this.repo.findByTopicId(topicId);
    if (!material) throw new NotFoundError('Taught material not found');
    if (
      !caller.isService &&
      caller.role !== 'super_admin' &&
      material.schoolId !== caller.schoolId
    ) {
      throw new ForbiddenError('Forbidden: This material belongs to another school');
    }
    return material;
  }

  /** Stores (replaces) the notes or the quiz JSON of a material: the AI service only. */
  async saveContent(
    topicId: string,
    input: SaveTaughtContentInput,
    caller: Caller,
  ): Promise<TaughtMaterial> {
    if (!caller.isService) {
      throw new ForbiddenError('Forbidden: Only the AI service can store notes and quizzes');
    }
    const problem = validateTaughtContent(input.type, input.data);
    if (problem) throw new BadRequestError(problem);
    const material = await this.repo.findByTopicId(topicId);
    if (!material) throw new NotFoundError('Taught material not found');
    const updated = await this.repo.saveContent(material.id, input.type, input.data);
    if (!updated) throw new NotFoundError('Taught material not found');
    // First notes for this lesson: let the grade know. A failed push must not fail the save.
    if (input.type === 'notes' && material.notes === null) {
      await this.notifyLessonReady(material.id).catch((err: unknown) => {
        logger.warn({ err, topicId }, 'Could not queue the lesson-ready push');
      });
    }
    return updated;
  }

  /** Soft-deletes a material; its topic id can then be used again. */
  async remove(topicId: string, caller: Caller): Promise<void> {
    const material = await this.getForWrite(topicId, caller);
    if (!(await this.repo.softDelete(material.id))) {
      throw new NotFoundError('Taught material not found');
    }
  }

  // ─── Checks ─────────────────────────────────────────────────────────────────

  private async getForWrite(topicId: string, caller: Caller): Promise<TaughtMaterial> {
    const material = await this.getByTopicId(topicId, caller);
    await this.assertTeacherTeaches(caller, material.gradeId, material.subjectId);
    return material;
  }

  /** Super admins name the school; teachers use (and may only use) their own. */
  private async resolveSchool(requested: string | undefined, caller: Caller): Promise<string> {
    if (caller.role === 'super_admin') {
      if (!requested) throw new BadRequestError('schoolId is required');
      if (!(await this.schoolsRepo.findById(requested))) {
        throw new NotFoundError('School not found');
      }
      return requested;
    }
    if (!caller.schoolId) throw new ForbiddenError('Forbidden: No school context');
    if (requested && requested !== caller.schoolId) {
      throw new ForbiddenError('Forbidden: You can only upload material for your own school');
    }
    return caller.schoolId;
  }

  private async assertGradeSubjectChapter(
    schoolId: string,
    gradeId: string,
    subjectId: string,
    chapterId: string,
  ): Promise<void> {
    const subject = await this.subjectsRepo.findById(subjectId);
    if (!subject) throw new NotFoundError('Subject not found');
    if (subject.schoolId !== schoolId) {
      throw new BadRequestError('The subject does not belong to this school');
    }
    if (subject.status !== 'active') {
      throw new BadRequestError('Material can only be added to an active subject');
    }

    const grade = await this.gradesRepo.findById(gradeId);
    if (!grade) throw new NotFoundError('Grade not found');
    if (grade.schoolId !== schoolId) {
      throw new BadRequestError('The grade does not belong to this school');
    }
    const link = await this.subjectsRepo.findGradeSubject(gradeId, subjectId);
    if (link?.status !== 'active') {
      throw new BadRequestError(`${subject.name} is not taught in ${grade.name}`);
    }

    const chapter = await this.chaptersRepo.findById(chapterId);
    if (!chapter) throw new NotFoundError('Chapter not found');
    if (chapter.subjectId !== subjectId || chapter.schoolId !== schoolId) {
      throw new BadRequestError(`The chapter does not belong to ${subject.name}`);
    }
  }

  /** Teachers must be assigned to the grade and subject; super admins may act on any. */
  private async assertTeacherTeaches(
    caller: Caller,
    gradeId: string,
    subjectId: string,
  ): Promise<void> {
    if (!isTeacher(caller.role)) return;
    if (!caller.userId) throw new ForbiddenError('Teacher user ID is required');
    const teacher = await this.teachersRepo.findByUserId(caller.userId);
    if (!teacher) throw new NotFoundError('Teacher profile not found for this account');
    if (!(await this.repo.teacherTeaches(teacher.id, gradeId, subjectId))) {
      throw new ForbiddenError(
        'Forbidden: You are not assigned to teach this subject in this grade',
      );
    }
  }
}

export const taughtMaterialsService = new TaughtMaterialsService();
