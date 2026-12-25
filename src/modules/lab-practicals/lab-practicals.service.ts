import {
  labPracticalsRepository,
  type LabPracticalGradeInfo,
  type LabPracticalSummaryRow,
  type LabPracticalsRepository,
} from './lab-practicals.repository.js';
import { schoolsRepository, type SchoolsRepository } from '../schools/schools.repository.js';
import { subjectsRepository, type SubjectsRepository } from '../subjects/subjects.repository.js';
import { gradesRepository, type GradesRepository } from '../grades/grades.repository.js';
import { studentsRepository, type StudentsRepository } from '../students/students.repository.js';
import type { LabPractical } from '../../db/schema/lab-practicals.js';
import type { UserRole } from '../../db/schema/users.js';
import type {
  CreateLabPracticalInput,
  ListLabPracticalsQuery,
  ListMyPracticalsQuery,
  ListSubjectPracticalsQuery,
  UpdateLabPracticalInput,
} from './lab-practicals.schemas.js';
import {
  validatePractical,
  type PracticalValidationError,
} from './definition/validate-practical.js';
import type { Practical } from './definition/practical.types.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/app-error.js';
import { DEFAULT_PAGE_SIZE } from '../../config/constants.js';
import {
  decodeCursor,
  buildPaginatedResponse,
  type PaginatedResult,
} from '../../lib/pagination.js';
import { withTransaction, type Transaction } from '../../db/transaction.js';

export interface LabPracticalSummary extends LabPracticalSummaryRow {
  grades: LabPracticalGradeInfo[];
}

export interface LabPracticalDetail extends LabPractical {
  subjectName: string | null;
  grades: LabPracticalGradeInfo[];
}

export interface UploadFormSubject {
  id: string;
  name: string;
  code: string;
  /** Grades where the subject is taught: the only valid choices for a practical. */
  grades: LabPracticalGradeInfo[];
}

export interface ValidationReport {
  valid: boolean;
  errors: PracticalValidationError[];
  /** Key facts from a valid practical, for a confirmation screen before upload. */
  summary?: { id: string; title: string; subject: string; grade: string; steps: number };
}

/**
 * Lab engines the app can run. A practical's JSON `subject` must be one of
 * these; add an id here when the frontend gains a new engine (e.g. biology).
 */
export const LAB_ENGINES: readonly string[] = ['chemistry', 'physics', 'biology'];

/** Schema check plus: does the app have an engine for this practical? */
function checkDefinition(raw: unknown): ReturnType<typeof validatePractical> {
  const result = validatePractical(raw);
  if (result.ok && !LAB_ENGINES.includes(result.practical.subject)) {
    return {
      ok: false,
      errors: [
        {
          path: 'subject',
          message: `"${result.practical.subject}" is not an available lab subject (available: ${LAB_ENGINES.join(', ')})`,
        },
      ],
    };
  }
  return result;
}

/** Thrown for invalid practical JSON; `details.errors` lists each problem with its JSON path. */
function invalidDefinition(errors: PracticalValidationError[]): BadRequestError {
  return new BadRequestError('The practical JSON is not valid', { errors });
}

export class LabPracticalsService {
  constructor(
    private readonly repo: LabPracticalsRepository = labPracticalsRepository,
    private readonly schoolsRepo: SchoolsRepository = schoolsRepository,
    private readonly subjectsRepo: SubjectsRepository = subjectsRepository,
    private readonly gradesRepo: GradesRepository = gradesRepository,
    private readonly studentsRepo: StudentsRepository = studentsRepository,
    private readonly txRunner: <T>(
      fn: (tx: Transaction) => Promise<T>,
    ) => Promise<T> = withTransaction,
  ) {}

  // ─── Validation ─────────────────────────────────────────────────────────────

  /** Checks a practical JSON without saving (structure and internal references). */
  validateDefinition(raw: unknown): ValidationReport {
    const result = checkDefinition(raw);
    if (!result.ok) return { valid: false, errors: result.errors };
    const p = result.practical;
    return {
      valid: true,
      errors: [],
      summary: {
        id: p.id,
        title: p.title,
        subject: p.subject,
        grade: p.grade,
        steps: p.steps.length,
      },
    };
  }

  private parseDefinition(raw: unknown): Practical {
    const result = checkDefinition(raw);
    if (!result.ok) throw invalidDefinition(result.errors);
    return result.practical;
  }

  /**
   * The subject must belong to the school and be taught in every chosen grade,
   * otherwise students of that grade would never see the practical.
   */
  private async assertSubjectAndGrades(
    schoolId: string,
    subjectId: string,
    gradeIds: string[],
  ): Promise<void> {
    const subject = await this.subjectsRepo.findById(subjectId);
    if (!subject) throw new NotFoundError('Subject not found');
    if (subject.schoolId !== schoolId) {
      throw new BadRequestError('The subject does not belong to the selected school');
    }
    if (subject.status !== 'active') {
      throw new BadRequestError('Practicals can only be added to an active subject');
    }

    const problems: string[] = [];
    for (const gradeId of gradeIds) {
      const grade = await this.gradesRepo.findById(gradeId);
      if (!grade) {
        problems.push(`Grade ${gradeId} was not found`);
        continue;
      }
      if (grade.schoolId !== schoolId) {
        problems.push(`${grade.name} belongs to a different school`);
        continue;
      }
      const link = await this.subjectsRepo.findGradeSubject(gradeId, subjectId);
      if (link?.status !== 'active') {
        problems.push(`${subject.name} is not taught in ${grade.name}`);
      }
    }
    if (problems.length > 0) {
      throw new BadRequestError('Some selected grades cannot use this practical', {
        grades: problems,
      });
    }
  }

  private async assertSlugFree(schoolId: string, slug: string, exceptId?: string): Promise<void> {
    const existing = await this.repo.findBySchoolAndSlug(schoolId, slug);
    if (existing && existing.id !== exceptId) {
      throw new ConflictError(
        `A practical with id "${slug}" already exists for this school. Change "id" in the JSON or edit the existing practical.`,
      );
    }
  }

  private async withGrades(rows: LabPracticalSummaryRow[]): Promise<LabPracticalSummary[]> {
    const gradeMap = await this.repo.gradesFor(rows.map((r) => r.id));
    return rows.map((row) => ({ ...row, grades: gradeMap.get(row.id) ?? [] }));
  }

  private async detail(practical: LabPractical): Promise<LabPracticalDetail> {
    const [gradeMap, subjectName] = await Promise.all([
      this.repo.gradesFor([practical.id]),
      this.repo.subjectName(practical.subjectId),
    ]);
    return { ...practical, subjectName, grades: gradeMap.get(practical.id) ?? [] };
  }

  private async page(
    filters: Parameters<LabPracticalsRepository['list']>[0],
    query: { limit?: number | undefined; cursor?: string | undefined },
  ): Promise<PaginatedResult<LabPracticalSummary>> {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const cursor = query.cursor ? (decodeCursor(query.cursor) ?? undefined) : undefined;
    const rows = await this.repo.list(filters, limit, cursor);
    const result = buildPaginatedResponse(rows, limit, (r) => ({
      createdAt: r.createdAt,
      id: r.id,
    }));
    return { ...result, data: await this.withGrades(result.data) };
  }

  // ─── Super admin: upload and manage ─────────────────────────────────────────

  /** Subjects of a school with the grades that teach them, for the upload form. */
  async getUploadFormOptions(schoolId: string): Promise<{ subjects: UploadFormSubject[] }> {
    const school = await this.schoolsRepo.findById(schoolId);
    if (!school) throw new NotFoundError('School not found');
    const rows = await this.repo.subjectGradePairs(schoolId);
    const bySubject = new Map<string, UploadFormSubject>();
    for (const row of rows) {
      const subject = bySubject.get(row.subjectId) ?? {
        id: row.subjectId,
        name: row.subjectName,
        code: row.subjectCode,
        grades: [],
      };
      subject.grades.push({
        id: row.gradeId,
        name: row.gradeName,
        gradeNumber: row.gradeNumber,
        section: row.section,
      });
      bySubject.set(row.subjectId, subject);
    }
    return { subjects: [...bySubject.values()] };
  }

  async createPractical(
    input: CreateLabPracticalInput,
    callerUserId: string | undefined,
  ): Promise<LabPracticalDetail> {
    const definition = this.parseDefinition(input.definition);

    const school = await this.schoolsRepo.findById(input.schoolId);
    if (!school) throw new NotFoundError('School not found');

    await this.assertSubjectAndGrades(input.schoolId, input.subjectId, input.gradeIds);
    await this.assertSlugFree(input.schoolId, definition.id);

    const created = await this.txRunner((tx) =>
      this.repo.create(
        {
          schoolId: input.schoolId,
          subjectId: input.subjectId,
          slug: definition.id,
          title: definition.title,
          labSubject: definition.subject,
          schemaVersion: definition.schemaVersion,
          definition: definition,
          status: input.status,
          createdBy: callerUserId ?? null,
        },
        input.gradeIds,
        tx,
      ),
    );
    return this.detail(created);
  }

  async updatePractical(
    practicalId: string,
    input: UpdateLabPracticalInput,
    callerUserId: string | undefined,
  ): Promise<LabPracticalDetail> {
    const existing = await this.repo.findById(practicalId);
    if (!existing) throw new NotFoundError('Practical not found');

    const definition =
      input.definition !== undefined ? this.parseDefinition(input.definition) : null;
    if (definition && definition.id !== existing.slug) {
      await this.assertSlugFree(existing.schoolId, definition.id, existing.id);
    }

    // Re-check the subject/grade pairing whenever either side changes.
    if (input.subjectId !== undefined || input.gradeIds !== undefined) {
      const subjectId = input.subjectId ?? existing.subjectId;
      const gradeIds =
        input.gradeIds ??
        ((await this.repo.gradesFor([existing.id])).get(existing.id) ?? []).map((g) => g.id);
      await this.assertSubjectAndGrades(existing.schoolId, subjectId, gradeIds);
    }

    const updated = await this.txRunner(async (tx) => {
      const row = await this.repo.update(
        practicalId,
        {
          subjectId: input.subjectId,
          status: input.status,
          ...(definition
            ? {
                slug: definition.id,
                title: definition.title,
                labSubject: definition.subject,
                schemaVersion: definition.schemaVersion,
                definition: definition,
                bumpVersion: true,
              }
            : {}),
          updatedBy: callerUserId ?? null,
        },
        tx,
      );
      if (row && input.gradeIds) {
        await this.repo.replaceGrades(practicalId, existing.schoolId, input.gradeIds, tx);
      }
      return row;
    });
    if (!updated) throw new NotFoundError('Practical not found');
    return this.detail(updated);
  }

  async deletePractical(practicalId: string): Promise<void> {
    const deleted = await this.repo.softDelete(practicalId);
    if (!deleted) throw new NotFoundError('Practical not found');
  }

  // ─── Staff: browse ──────────────────────────────────────────────────────────

  async listPracticals(
    query: Partial<ListLabPracticalsQuery>,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<PaginatedResult<LabPracticalSummary>> {
    const schoolId = callerRole === 'super_admin' ? query.schoolId : (callerSchoolId ?? undefined);
    if (callerRole !== 'super_admin' && !schoolId) {
      throw new ForbiddenError('Forbidden: No school context');
    }
    return this.page(
      {
        schoolId,
        subjectId: query.subjectId,
        gradeId: query.gradeId,
        status: query.status,
        search: query.search,
      },
      query,
    );
  }

  /** All practicals uploaded for a subject (the subject's "Practicals" view). */
  async listSubjectPracticals(
    subjectId: string,
    query: Partial<ListSubjectPracticalsQuery>,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<PaginatedResult<LabPracticalSummary>> {
    const subject = await this.subjectsRepo.findById(subjectId);
    if (!subject) throw new NotFoundError('Subject not found');
    if (callerRole !== 'super_admin' && subject.schoolId !== callerSchoolId) {
      throw new ForbiddenError('Forbidden: Access to this subject is not allowed');
    }
    return this.page(
      { subjectId, gradeId: query.gradeId, status: query.status, search: query.search },
      query,
    );
  }

  async getPractical(
    practicalId: string,
    callerSchoolId: string | null | undefined,
    callerRole: UserRole | undefined,
  ): Promise<LabPracticalDetail> {
    const practical = await this.repo.findById(practicalId);
    if (!practical) throw new NotFoundError('Practical not found');
    if (callerRole !== 'super_admin' && practical.schoolId !== callerSchoolId) {
      throw new ForbiddenError('Forbidden: Cannot access practicals from another school');
    }
    return this.detail(practical);
  }

  // ─── Students ───────────────────────────────────────────────────────────────

  private async studentContext(callerUserId: string) {
    const profile = await this.studentsRepo.findProfileByUserId(callerUserId);
    if (!profile) throw new NotFoundError('Student profile not found');
    if (profile.status !== 'active') throw new ForbiddenError('Student account is not active');
    return profile;
  }

  /** Published practicals shared with the student's own grade. */
  async listMyPracticals(
    callerUserId: string,
    query: Partial<ListMyPracticalsQuery>,
  ): Promise<LabPracticalSummary[]> {
    const profile = await this.studentContext(callerUserId);
    const rows = await this.repo.list(
      {
        schoolId: profile.schoolId,
        gradeId: profile.gradeId,
        subjectId: query.subjectId,
        status: 'published',
      },
      // Students see every practical for their grade in one list.
      500,
    );
    return this.withGrades(rows.slice(0, 500));
  }

  /**
   * One practical with its JSON, only if it is published and shared with the
   * student's grade. Otherwise 404, so other grades' practicals stay hidden.
   */
  async getMyPractical(callerUserId: string, practicalId: string): Promise<LabPracticalDetail> {
    const profile = await this.studentContext(callerUserId);
    const practical = await this.repo.findById(practicalId);
    const visible =
      practical?.status === 'published' &&
      practical.schoolId === profile.schoolId &&
      (await this.repo.isSharedWithGrade(practical.id, profile.gradeId));
    if (!practical || !visible) throw new NotFoundError('Practical not found');
    return this.detail(practical);
  }
}

export const labPracticalsService = new LabPracticalsService();
