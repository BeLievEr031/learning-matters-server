import type { NextFunction, Request, Response } from 'express';
import { appConfigService, type AppConfigService } from './app-config.service.js';

export class AppConfigController {
  constructor(private readonly service: AppConfigService = appConfigService) {}

  getStudentAppConfig = (_req: Request, res: Response, next: NextFunction): void => {
    try {
      // Short cache: a maintenance switch takes effect within a minute.
      res.set('Cache-Control', 'public, max-age=60');
      res.status(200).json({ data: this.service.getStudentAppConfig() });
    } catch (err) {
      next(err);
    }
  };
}

export const appConfigController = new AppConfigController();
