import { Router } from 'express';
import { appConfigController } from './app-config.controller.js';

/**
 * Router mounted at /api/v1/app. Public (no login): the app reads it at launch.
 */
export const appConfigRouter: Router = Router();

appConfigRouter.get('/config', appConfigController.getStudentAppConfig);
