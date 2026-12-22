import type { Request, Response, NextFunction } from 'express';
import { labPracticalsService, type LabPracticalsService } from './lab-practicals.service.js';
import type { CreateLabPracticalInput, UpdateLabPracticalInput } from './lab-practicals.schemas.js';
import { UnauthorizedError } from '../../lib/app-error.js';

export class LabPracticalsController {
  constructor(private readonly service: LabPracticalsService = labPracticalsService) {}

  validate = (req: Request, res: Response, next: NextFunction): void => {
    try {
      const { definition } = req.body as { definition: unknown };
      res.status(200).json({ data: this.service.validateDefinition(definition) });
    } catch (err) {
      next(err);
    }
  };

  formOptions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { schoolId } = req.query as { schoolId: string };
      res.status(200).json({ data: await this.service.getUploadFormOptions(schoolId) });
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const practical = await this.service.createPractical(
        req.body as CreateLabPracticalInput,
        req.user?.id,
      );
      res.status(201).json({ data: practical });
    } catch (err) {
      next(err);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.listPracticals(
        req.query,
        req.user?.schoolId,
        req.user?.role,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  listBySubject = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.listSubjectPracticals(
        req.params.subjectId as string,
        req.query,
        req.user?.schoolId,
        req.user?.role,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const practical = await this.service.getPractical(
        req.params.practicalId as string,
        req.user?.schoolId,
        req.user?.role,
      );
      res.status(200).json({ data: practical });
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const practical = await this.service.updatePractical(
        req.params.practicalId as string,
        req.body as UpdateLabPracticalInput,
        req.user?.id,
      );
      res.status(200).json({ data: practical });
    } catch (err) {
      next(err);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.deletePractical(req.params.practicalId as string);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  };

  listMine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError('Authentication required');
      const practicals = await this.service.listMyPracticals(req.user.id, req.query);
      res.status(200).json({ data: practicals });
    } catch (err) {
      next(err);
    }
  };

  getMine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError('Authentication required');
      const practical = await this.service.getMyPractical(
        req.user.id,
        req.params.practicalId as string,
      );
      res.status(200).json({ data: practical });
    } catch (err) {
      next(err);
    }
  };
}

export const labPracticalsController = new LabPracticalsController();
