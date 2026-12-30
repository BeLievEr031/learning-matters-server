import { BadRequestError } from '../../lib/app-error.js';
import { studentsRepository } from '../students/students.repository.js';
import { resolveActiveStudent } from '../lessons/lessons.service.js';
import { labPracticalsService } from './lab-practicals.service.js';
import { labAttemptsRepository, type LabAttemptsRepository } from './lab-attempts.repository.js';
import type { LabAttempt } from '../../db/schema/lab-attempts.js';
import type { ListLabAttemptsQuery, SubmitLabAttemptInput } from './lab-attempts.schemas.js';

export interface LabAttemptDto {
  attemptId: string;
  practicalId: string;
  practicalTitle?: string;
  score: number;
  completed: boolean;
  completedSteps: number;
  totalSteps: number;
  mistakes: number;
  hintsUsed: number;
  durationSec: number;
  summary: unknown;
  submittedAt: string;
}

function toDto(a: LabAttempt & { practicalTitle?: string }): LabAttemptDto {
  return {
    attemptId: a.id,
    practicalId: a.practicalId,
    ...(a.practicalTitle !== undefined ? { practicalTitle: a.practicalTitle } : {}),
    score: a.score,
    completed: a.completed,
    completedSteps: a.completedSteps,
    totalSteps: a.totalSteps,
    mistakes: a.mistakes,
    hintsUsed: a.hintsUsed,
    durationSec: a.durationSec,
    summary: a.summary,
    submittedAt: a.submittedAt.toISOString(),
  };
}

export class LabAttemptsService {
  constructor(
    private readonly repo: LabAttemptsRepository = labAttemptsRepository,
    private readonly practicals: Pick<
      typeof labPracticalsService,
      'getMyPractical'
    > = labPracticalsService,
    private readonly studentsRepo = studentsRepository,
  ) {}

  async submit(
    userId: string,
    practicalId: string,
    input: SubmitLabAttemptInput,
  ): Promise<LabAttemptDto> {
    // 404 unless the practical is published and shared with the student's grade.
    await this.practicals.getMyPractical(userId, practicalId);
    const { studentId } = await resolveActiveStudent(this.studentsRepo, userId);
    if (input.completedSteps > input.totalSteps) {
      throw new BadRequestError('completedSteps cannot be more than totalSteps');
    }
    const existing = await this.repo.findByClientId(studentId, input.clientAttemptId);
    if (existing) return toDto(existing);
    const attempt = await this.repo.create({
      studentId,
      practicalId,
      clientAttemptId: input.clientAttemptId,
      score: input.score,
      completed: input.completed,
      completedSteps: input.completedSteps,
      totalSteps: input.totalSteps,
      mistakes: input.mistakes,
      hintsUsed: input.hintsUsed,
      durationSec: Math.round(input.durationMs / 1000),
      summary: input.summary ?? null,
    });
    return toDto(attempt);
  }

  async list(userId: string, query: ListLabAttemptsQuery): Promise<LabAttemptDto[]> {
    const { studentId } = await resolveActiveStudent(this.studentsRepo, userId);
    return (await this.repo.list(studentId, query.limit, query.practicalId)).map(toDto);
  }

  async best(userId: string) {
    const { studentId } = await resolveActiveStudent(this.studentsRepo, userId);
    return this.repo.bestByPractical(studentId);
  }
}

export const labAttemptsService = new LabAttemptsService();
