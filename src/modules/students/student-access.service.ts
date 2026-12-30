import { ForbiddenError, NotFoundError } from '../../lib/app-error.js';
import { studentsRepository } from './students.repository.js';
import { subjectsRepository } from '../subjects/subjects.repository.js';
import { chaptersRepository } from '../chapters/chapters.repository.js';

/**
 * Grade-level access rules for students. School scoping alone lets a student read
 * any grade of their school; these checks keep them to the subjects of their own grade.
 */
export class StudentAccessService {
  constructor(
    private readonly studentsRepo = studentsRepository,
    private readonly subjectsRepo = subjectsRepository,
    private readonly chaptersRepo = chaptersRepository,
  ) {}

  /** Throws unless `subjectId` is assigned to the grade of the student behind `userId`. */
  async assertSubjectInOwnGrade(userId: string, subjectId: string): Promise<void> {
    const student = await this.studentsRepo.findByUserId(userId);
    if (student?.status !== 'active') {
      throw new ForbiddenError('Forbidden: No active student profile for this account');
    }
    const assignment = await this.subjectsRepo.findGradeSubject(student.gradeId, subjectId);
    if (!assignment) {
      throw new ForbiddenError('Forbidden: This subject is not part of your grade');
    }
  }

  /** Throws unless the chapter's subject belongs to the student's grade. */
  async assertChapterInOwnGrade(userId: string, chapterId: string): Promise<void> {
    const chapter = await this.chaptersRepo.findById(chapterId);
    if (!chapter) {
      throw new NotFoundError('Chapter not found');
    }
    await this.assertSubjectInOwnGrade(userId, chapter.subjectId);
  }
}

export const studentAccessService = new StudentAccessService();
