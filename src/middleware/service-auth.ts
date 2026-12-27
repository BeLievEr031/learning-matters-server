import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { env } from '../config/env.js';
import { UnauthorizedError } from '../lib/app-error.js';
import type { UserRole } from '../db/schema/users.js';
import { authenticate } from './authenticate.js';
import { authorize } from './authorize.js';

/** Header a backend service (the AI notes/quiz service) sends its secret key in. */
export const SERVICE_KEY_HEADER = 'x-service-key';

/** Set on `res.locals.serviceClient` once a service key is verified. */
export const AI_SERVICE = 'ai-service';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Constant-time match against every configured key (hashing gives equal lengths). */
function isValidServiceKey(key: string): boolean {
  const given = digest(key);
  let match = false;
  for (const allowed of env.AI_SERVICE_API_KEYS) {
    if (timingSafeEqual(given, digest(allowed))) match = true;
  }
  return match;
}

/** Whether this request was made by a verified backend service. */
export function isServiceRequest(res: Response): boolean {
  return res.locals.serviceClient === AI_SERVICE;
}

/**
 * Only a backend service holding a key from AI_SERVICE_API_KEYS may call the
 * route. A teacher's login token is not enough.
 */
export function requireServiceKey(req: Request, res: Response, next: NextFunction): void {
  const key = req.headers[SERVICE_KEY_HEADER];
  if (typeof key !== 'string' || key.length === 0) {
    throw new UnauthorizedError('Missing service key');
  }
  if (env.AI_SERVICE_API_KEYS.length === 0 || !isValidServiceKey(key)) {
    throw new UnauthorizedError('Invalid service key');
  }
  res.locals.serviceClient = AI_SERVICE;
  next();
}

/**
 * Either a backend service with a valid key (when the X-Service-Key header is
 * sent), or a logged-in user with one of `roles`.
 */
export function authenticateUserOrService(...roles: UserRole[]): RequestHandler {
  const roleCheck = authorize(...roles);
  return (req, res, next) => {
    if (req.headers[SERVICE_KEY_HEADER] !== undefined) {
      requireServiceKey(req, res, next);
      return;
    }
    // authenticate throws (401) or sets req.user. It wraps next() in a
    // try/catch that would turn a 403 into a 401, so the role check runs
    // after it returns rather than inside its callback.
    authenticate(req, res, () => undefined);
    void roleCheck(req, res, next);
  };
}
