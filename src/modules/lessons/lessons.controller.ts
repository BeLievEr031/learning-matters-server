import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/app-error.js';
import { lessonsService, type LessonsService } from './lessons.service.js';
import type { LessonCalendarQuery, ListLessonsQuery, RecordReadInput } from './lessons.schemas.js';

export class LessonsController {
  constructor(private readonly service: LessonsService = lessonsService) {}

  private userId(req: Request): string {
    if (!req.user) throw new UnauthorizedError('Authentication required');
    return req.user.id;
  }

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const lessons = await this.service.list(
        this.userId(req),
        req.query as unknown as ListLessonsQuery,
      );
      res.status(200).json({ data: lessons });
    } catch (err) {
      next(err);
    }
  };

  calendar = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const days = await this.service.calendar(
        this.userId(req),
        req.query as unknown as LessonCalendarQuery,
      );
      res.status(200).json({ data: days });
    } catch (err) {
      next(err);
    }
  };

  get = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const lesson = await this.service.get(this.userId(req), req.params.topicId as string);
      res.status(200).json({ data: lesson });
    } catch (err) {
      next(err);
    }
  };

  recordRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.recordRead(
        this.userId(req),
        req.params.topicId as string,
        req.body as RecordReadInput,
      );
      res.status(200).json({ data: result });
    } catch (err) {
      next(err);
    }
  };
}

export const lessonsController = new LessonsController();
