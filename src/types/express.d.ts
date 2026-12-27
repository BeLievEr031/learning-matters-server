import type { UserRole } from '../db/schema/users.js';

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  schoolId: string | null;
  /** Signed in with a temporary password: only allowed to change it (and log out). */
  mustChangePassword?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      id?: string;
      user?: AuthenticatedUser;
    }
  }
}
