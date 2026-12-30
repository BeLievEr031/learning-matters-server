import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/app-error.js';
import { quizService, type QuizService } from './quiz.service.js';
import type { ListAttemptsQuery, SubmitQuizInput } from './lessons.schemas.js';

export class QuizController {
  constructor(private readonly service: QuizService = quizService) {}

  private userId(req: Request): string {
    if (!req.user) throw new UnauthorizedError('Authentication required');
    return req.user.id;
  }

  getQuiz = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const quiz = await this.service.getQuiz(this.userId(req), req.params.topicId as string);
      res.status(200).json({ data: quiz });
    } catch (err) {
      next(err);
    }
  };

  submit = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.submit(
        this.userId(req),
        req.params.topicId as string,
        req.body as SubmitQuizInput,
      );
      res.status(201).json({ data: result });
    } catch (err) {
      next(err);
    }
  };

  listAttempts = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const attempts = await this.service.list(
        this.userId(req),
        req.query as unknown as ListAttemptsQuery,
      );
      res.status(200).json({ data: attempts });
    } catch (err) {
      next(err);
    }
  };

  getAttempt = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const attempt = await this.service.getAttempt(
        this.userId(req),
        req.params.attemptId as string,
      );
      res.status(200).json({ data: attempt });
    } catch (err) {
      next(err);
    }
  };
}

export const quizController = new QuizController();
