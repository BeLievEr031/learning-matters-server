import type { Request, Response, NextFunction } from 'express';
import {
  taughtMaterialsService,
  type Caller,
  type TaughtMaterialsService,
} from './taught-materials.service.js';
import { isServiceRequest } from '../../middleware/service-auth.js';
import type {
  CreateTaughtMaterialInput,
  ListTaughtMaterialsQuery,
  SaveTaughtContentInput,
} from './taught-materials.schemas.js';

const callerOf = (req: Request, res: Response): Caller => ({
  userId: req.user?.id,
  role: req.user?.role,
  schoolId: req.user?.schoolId,
  isService: isServiceRequest(res),
});

export class TaughtMaterialsController {
  constructor(private readonly service: TaughtMaterialsService = taughtMaterialsService) {}

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const material = await this.service.create(
        req.body as CreateTaughtMaterialInput,
        callerOf(req, res),
      );
      res.status(201).json({ data: material });
    } catch (err) {
      next(err);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await this.service.list(
        req.query as unknown as ListTaughtMaterialsQuery,
        callerOf(req, res),
      );
      res.status(200).json({ data: items });
    } catch (err) {
      next(err);
    }
  };

  getByTopicId = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const material = await this.service.getByTopicId(
        req.params.topicId as string,
        callerOf(req, res),
      );
      res.status(200).json({ data: material });
    } catch (err) {
      next(err);
    }
  };

  saveContent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const material = await this.service.saveContent(
        req.params.topicId as string,
        req.body as SaveTaughtContentInput,
        callerOf(req, res),
      );
      res.status(200).json({ data: material });
    } catch (err) {
      next(err);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.remove(req.params.topicId as string, callerOf(req, res));
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  };
}

export const taughtMaterialsController = new TaughtMaterialsController();
