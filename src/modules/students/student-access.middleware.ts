import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { UnauthorizedError } from '../../lib/app-error.js';
import { studentAccessService } from './student-access.service.js';

type Scope = { subjectParam: string } | { chapterParam: string };

/**
 * For callers with the `student` role, checks that the subject (or the chapter's
 * subject) named by a route param belongs to their own grade. Other roles pass
 * through unchanged; their school scoping stays in the services.
 *
 * Place after `authenticate`/`authorize`/`validate`, so params are already parsed.
 */
export function restrictStudentToOwnGrade(scope: Scope): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError('Authentication required');
      if (req.user.role !== 'student') {
        next();
        return;
      }
      const params = req.params as Record<string, string | undefined>;
      if ('subjectParam' in scope) {
        await studentAccessService.assertSubjectInOwnGrade(
          req.user.id,
          params[scope.subjectParam] ?? '',
        );
      } else {
        await studentAccessService.assertChapterInOwnGrade(
          req.user.id,
          params[scope.chapterParam] ?? '',
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
