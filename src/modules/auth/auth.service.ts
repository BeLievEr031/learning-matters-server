import argon2 from 'argon2';
import { usersRepository, type UserSafe } from '../users/users.repository.js';
import { tokenService, type TokenPair } from './token.service.js';
import type { RegisterInput, LoginInput } from './auth.schemas.js';
import { ConflictError, ForbiddenError, UnauthorizedError } from '../../lib/app-error.js';
import type { UserRole } from '../../db/schema/users.js';
import {
  ARGON2_MEMORY_COST,
  ARGON2_TIME_COST,
  ARGON2_PARALLELISM,
} from '../../config/constants.js';

// Precomputed argon2 hash for constant-time dummy verification when user is not found
const DUMMY_HASH = '$argon2id$v=19$m=65536,t=3,p=1$c29tZXNhbHQ$RdescudvJCsgqlfreSaAcw';

export interface AuthResult {
  user: UserSafe;
  tokens: TokenPair;
}

export class AuthService {
  constructor(
    private readonly userRepo = usersRepository,
    private readonly tokens = tokenService,
  ) {}

  /**
   * Create a user account on behalf of an admin. Only a super admin can create
   * another super admin, and a school admin can only add users to their own school.
   */
  async register(
    input: RegisterInput,
    caller: { role: UserRole | undefined; schoolId: string | null | undefined },
  ): Promise<UserSafe> {
    if (input.role === 'super_admin' && caller.role !== 'super_admin') {
      throw new ForbiddenError('Forbidden: Only a super admin can create another super admin');
    }
    let schoolId = input.schoolId ?? null;
    if (caller.role !== 'super_admin') {
      if (!caller.schoolId) throw new ForbiddenError('Forbidden: No school context');
      if (input.schoolId && input.schoolId !== caller.schoolId) {
        throw new ForbiddenError('Forbidden: You can only add users to your own school');
      }
      schoolId = caller.schoolId;
    }

    const normalizedEmail = input.email.trim().toLowerCase();

    const existing = await this.userRepo.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictError('User with this email already exists');
    }

    const passwordHash = await argon2.hash(input.password, {
      memoryCost: ARGON2_MEMORY_COST,
      timeCost: ARGON2_TIME_COST,
      parallelism: ARGON2_PARALLELISM,
    });

    const user = await this.userRepo.create({
      email: normalizedEmail,
      passwordHash,
      role: input.role,
      schoolId,
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      phone: input.phone ?? null,
    });

    return user;
  }

  /**
   * Authenticate credentials in constant time to prevent user enumeration.
   */
  async login(input: LoginInput, userAgent?: string, ip?: string): Promise<AuthResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await this.userRepo.findForAuthByEmail(normalizedEmail);

    let isValid = false;
    if (user) {
      isValid = await argon2.verify(user.passwordHash, input.password);
    } else {
      // Execute dummy argon2 hash verification to prevent timing attacks
      await argon2.verify(DUMMY_HASH, input.password);
    }

    if (!user || !isValid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (!user.isActive || user.deletedAt !== null) {
      throw new UnauthorizedError('Account is disabled');
    }

    const safeUser: UserSafe = {
      id: user.id,
      email: user.email,
      role: user.role,
      schoolId: user.schoolId ?? null,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      phone: user.phone ?? null,
      status: user.status,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      deletedAt: user.deletedAt,
    };

    const tokens = await this.tokens.generateTokens(
      { id: user.id, role: user.role, schoolId: user.schoolId ?? null },
      undefined,
      userAgent,
      ip,
    );

    return { user: safeUser, tokens };
  }

  /**
   * Rotate a valid refresh token.
   */
  async refresh(refreshToken: string, userAgent?: string, ip?: string): Promise<TokenPair> {
    return this.tokens.rotateRefreshToken(refreshToken, userAgent, ip);
  }

  /**
   * Logout current session by revoking the refresh token.
   */
  async logout(refreshToken: string): Promise<void> {
    await this.tokens.revokeToken(refreshToken);
  }

  /**
   * Logout all sessions for the user.
   */
  async logoutAll(userId: string): Promise<void> {
    await this.tokens.revokeAllUserTokens(userId);
  }

  /**
   * Get the current authenticated user's full profile.
   */
  async getMe(userId: string): Promise<UserSafe | null> {
    return this.userRepo.findById(userId);
  }
}

export const authService = new AuthService();
