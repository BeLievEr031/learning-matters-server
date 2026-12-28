import type { Request, Response, NextFunction } from 'express';
import { studyNotesService, type StudyNotesService } from './study-notes.service.js';
import type { GenerateStudyNotesInput, UpdateStudyNoteInput } from './study-notes.schemas.js';

export class StudyNotesController {
  constructor(private readonly service: StudyNotesService = studyNotesService) {}

  generateStudyNotes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const note = await this.service.generateStudyNotes(
        req.body as GenerateStudyNotesInput,
        req.file,
        req.user?.id,
        req.user?.schoolId,
        req.user?.role,
      );
      res.status(201).json({ data: note });
    } catch (err) {
      next(err);
    }
  };

  listStudyNotes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.listStudyNotes(
        req.query,
        req.user?.id,
        req.user?.schoolId,
        req.user?.role,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  getStudyNoteById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const note = await this.service.getStudyNoteById(
        req.params.id as string,
        req.user?.schoolId,
        req.user?.role,
      );
      res.status(200).json({ data: note });
    } catch (err) {
      next(err);
    }
  };

  updateStudyNote = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const note = await this.service.updateStudyNote(
        req.params.id as string,
        req.body as UpdateStudyNoteInput,
        req.user?.id,
        req.user?.schoolId,
        req.user?.role,
      );
      res.status(200).json({ data: note });
    } catch (err) {
      next(err);
    }
  };

  deleteStudyNote = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.deleteStudyNote(
        req.params.id as string,
        req.user?.id,
        req.user?.schoolId,
        req.user?.role,
      );
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  };
}

export const studyNotesController = new StudyNotesController();
