import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/app-error.js';
import { notificationsService, type NotificationsService } from './notifications.service.js';
import { progressService, type ProgressService } from '../lessons/progress.service.js';
import type { RegisterDeviceInput, RemoveDeviceInput, TzQuery } from './notifications.schemas.js';

export class NotificationsController {
  constructor(
    private readonly service: NotificationsService = notificationsService,
    private readonly progress: ProgressService = progressService,
  ) {}

  private userId(req: Request): string {
    if (!req.user) throw new UnauthorizedError('Authentication required');
    return req.user.id;
  }

  registerDevice = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body as RegisterDeviceInput;
      await this.service.registerDevice(this.userId(req), body.token, body.platform);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  };

  removeDevice = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.removeDevice(this.userId(req), (req.body as RemoveDeviceInput).token);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  };

  inbox = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(200).json({ data: await this.service.inbox(this.userId(req)) });
    } catch (err) {
      next(err);
    }
  };

  getProgress = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tz } = req.query as unknown as TzQuery;
      res.status(200).json({ data: await this.progress.get(this.userId(req), tz) });
    } catch (err) {
      next(err);
    }
  };
}

export const notificationsController = new NotificationsController();
