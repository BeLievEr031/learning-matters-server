import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/app-error.js';
import { labAttemptsService, type LabAttemptsService } from './lab-attempts.service.js';
import type { ListLabAttemptsQuery, SubmitLabAttemptInput } from './lab-attempts.schemas.js';

export class LabAttemptsController {
  constructor(private readonly service: LabAttemptsService = labAttemptsService) {}

  private userId(req: Request): string {
    if (!req.user) throw new UnauthorizedError('Authentication required');
    return req.user.id;
  }

  submit = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const attempt = await this.service.submit(
        this.userId(req),
        req.params.practicalId as string,
        req.body as SubmitLabAttemptInput,
      );
      res.status(201).json({ data: attempt });
    } catch (err) {
      next(err);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const attempts = await this.service.list(
        this.userId(req),
        req.query as unknown as ListLabAttemptsQuery,
      );
      res.status(200).json({ data: attempts });
    } catch (err) {
      next(err);
    }
  };

  best = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(200).json({ data: await this.service.best(this.userId(req)) });
    } catch (err) {
      next(err);
    }
  };
}

export const labAttemptsController = new LabAttemptsController();
