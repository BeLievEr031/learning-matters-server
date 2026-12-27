import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { PasswordChangeRequiredError, UnauthorizedError } from '../lib/app-error.js';
import type { UserRole } from '../db/schema/users.js';

const VALID_ROLES: ReadonlySet<string> = new Set<UserRole>([
  'super_admin',
  'admin',
  'principal',
  'class_teacher',
  'teacher',
  'student',
]);

/**
 * Verifies the access token (cookie, else Bearer header) and sets `req.user`.
 * Throws UnauthorizedError when it is missing, invalid or expired.
 */
function verifyAccessToken(req: Request): void {
  let token: string | undefined;

  const rawCookieToken: unknown = req.cookies.accessToken;
  const cookieToken = typeof rawCookieToken === 'string' ? rawCookieToken.trim() : undefined;

  if (cookieToken) {
    token = cookieToken;
  } else if (req.headers.authorization?.startsWith('Bearer ')) {
    token = req.headers.authorization.slice(7).trim();
  }

  if (!token) {
    throw new UnauthorizedError('Missing or malformed Authorization header');
  }

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
    if (typeof decoded === 'string' || !decoded.sub) {
      throw new UnauthorizedError('Invalid access token payload');
    }

    const role: unknown = decoded.role;
    if (typeof role !== 'string' || !VALID_ROLES.has(role)) {
      throw new UnauthorizedError('Invalid access token payload');
    }

    const schoolId: unknown = decoded.schoolId;

    req.user = {
      id: decoded.sub,
      role: role as UserRole,
      schoolId: typeof schoolId === 'string' ? schoolId : null,
      ...(decoded.pwc === true ? { mustChangePassword: true } : {}),
    };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      throw err;
    }
    throw new UnauthorizedError('Invalid or expired access token');
  }
}

/**
 * Requires a valid login. Accounts still on a temporary password are refused
 * (403 PASSWORD_CHANGE_REQUIRED) until they choose their own.
 */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  verifyAccessToken(req);
  if (req.user?.mustChangePassword) throw new PasswordChangeRequiredError();
  next();
}

/**
 * Requires a valid login but also lets through accounts on a temporary
 * password. Only for changing the password, reading "me" and logging out.
 */
export function authenticateAllowingPasswordChange(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  verifyAccessToken(req);
  next();
}
