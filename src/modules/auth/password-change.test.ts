import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { env } from '../../config/env.js';
import { usersRepository, type UserSafe } from '../users/users.repository.js';
import { tokenService } from './token.service.js';
import { auditLogsRepository } from '../audit-logs/audit-logs.repository.js';
import type { ErrorResponsePayload } from '../../middleware/error-handler.js';

const teacher: UserSafe = {
  id: '55555555-5555-4555-a555-555555555555',
  email: 'teacher@school.edu',
  role: 'teacher',
  schoolId: '11111111-1111-4111-a111-111111111111',
  firstName: 'Edna',
  lastName: 'K',
  phone: null,
  status: 'active',
  isActive: true,
  mustChangePassword: true,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  deletedAt: null,
};

const accessToken = (pwc: boolean) =>
  jwt.sign(
    {
      sub: teacher.id,
      role: 'teacher',
      schoolId: teacher.schoolId,
      jti: `t-${String(pwc)}`,
      ...(pwc ? { pwc: true } : {}),
    },
    env.JWT_ACCESS_SECRET,
  );

const TEMP = 'Tmp#Pass7wordX';
const NEW = 'MyOwnPassword2026';
const newTokens = { accessToken: 'new-access', refreshToken: 'new-refresh' };

describe('Temporary passwords', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditLogsRepository, 'create').mockResolvedValue({} as never);
  });

  describe('a token from a temporary password', () => {
    it('is refused everywhere else with 403 PASSWORD_CHANGE_REQUIRED', async () => {
      const res = await request(createApp())
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${accessToken(true)}`);
      expect(res.status).toBe(403);
      expect((res.body as ErrorResponsePayload).error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    });

    it('can still read "me"', async () => {
      vi.spyOn(usersRepository, 'findById').mockResolvedValue(teacher);
      const res = await request(createApp())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken(true)}`);
      expect(res.status).toBe(200);
      expect((res.body as { user: UserSafe }).user.mustChangePassword).toBe(true);
    });

    it('a normal token is not affected', async () => {
      vi.spyOn(usersRepository, 'findById').mockResolvedValue({
        ...teacher,
        mustChangePassword: false,
      });
      const res = await request(createApp())
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${accessToken(false)}`);
      expect(res.status).toBe(200);
    });
  });

  describe('POST /api/v1/auth/change-password', () => {
    it('sets the new password, clears the flag and signs out other sessions', async () => {
      vi.spyOn(usersRepository, 'findForAuthById').mockResolvedValue({
        ...teacher,
        passwordHash: await argon2.hash(TEMP),
      });
      const setPassword = vi
        .spyOn(usersRepository, 'setPassword')
        .mockResolvedValue({ ...teacher, mustChangePassword: false });
      const revokeAll = vi.spyOn(tokenService, 'revokeAllUserTokens').mockResolvedValue();
      const generate = vi.spyOn(tokenService, 'generateTokens').mockResolvedValue(newTokens);

      const res = await request(createApp())
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${accessToken(true)}`)
        .send({ currentPassword: TEMP, newPassword: NEW });

      expect(res.status).toBe(200);
      const body = res.body as { user: UserSafe; tokens: typeof newTokens };
      expect(body.user.mustChangePassword).toBe(false);
      expect(body.tokens).toEqual(newTokens);
      expect(res.headers['set-cookie']).toBeDefined();
      const [id, hash, flag] = setPassword.mock.calls[0] ?? [];
      expect([id, flag]).toEqual([teacher.id, false]);
      expect(await argon2.verify(hash ?? '', NEW)).toBe(true);
      expect(revokeAll).toHaveBeenCalledWith(teacher.id);
      // The new tokens no longer carry the "must change password" flag.
      expect(generate.mock.calls[0]?.[0]).not.toHaveProperty('mustChangePassword', true);
    });

    it('rejects a wrong current password, the same password, or a well-known one (400)', async () => {
      vi.spyOn(usersRepository, 'findForAuthById').mockResolvedValue({
        ...teacher,
        passwordHash: await argon2.hash(TEMP),
      });
      const setPassword = vi.spyOn(usersRepository, 'setPassword');
      const app = createApp();
      const send = (body: object) =>
        request(app)
          .post('/api/v1/auth/change-password')
          .set('Authorization', `Bearer ${accessToken(true)}`)
          .send(body);

      const wrong = await send({ currentPassword: 'NotTheRightOne1', newPassword: NEW });
      const same = await send({ currentPassword: TEMP, newPassword: TEMP });
      const weak = await send({ currentPassword: TEMP, newPassword: 'short' });

      expect((wrong.body as ErrorResponsePayload).error.message).toBe(
        'Current password is incorrect',
      );
      expect([wrong.status, same.status, weak.status]).toEqual([400, 400, 400]);
      expect(setPassword).not.toHaveBeenCalled();
    });

    it('needs a login (401)', async () => {
      const res = await request(createApp())
        .post('/api/v1/auth/change-password')
        .send({ currentPassword: TEMP, newPassword: NEW });
      expect(res.status).toBe(401);
    });
  });

  describe('logging in with an old shared password', () => {
    it('flags the account and issues a token that must change the password', async () => {
      vi.spyOn(usersRepository, 'findForAuthByEmail').mockResolvedValue({
        ...teacher,
        mustChangePassword: false,
        passwordHash: await argon2.hash('Teacher@123'),
      });
      const flag = vi.spyOn(usersRepository, 'requirePasswordChange').mockResolvedValue();
      const generate = vi.spyOn(tokenService, 'generateTokens').mockResolvedValue(newTokens);

      const res = await request(createApp())
        .post('/api/v1/auth/login')
        .send({ email: teacher.email, password: 'Teacher@123' });

      expect(res.status).toBe(200);
      expect((res.body as { user: UserSafe }).user.mustChangePassword).toBe(true);
      expect(flag).toHaveBeenCalledWith(teacher.id);
      expect(generate.mock.calls[0]?.[0]).toMatchObject({ mustChangePassword: true });
    });

    it('leaves accounts with their own password alone', async () => {
      vi.spyOn(usersRepository, 'findForAuthByEmail').mockResolvedValue({
        ...teacher,
        mustChangePassword: false,
        passwordHash: await argon2.hash(NEW),
      });
      const flag = vi.spyOn(usersRepository, 'requirePasswordChange');
      vi.spyOn(tokenService, 'generateTokens').mockResolvedValue(newTokens);

      const res = await request(createApp())
        .post('/api/v1/auth/login')
        .send({ email: teacher.email, password: NEW });

      expect((res.body as { user: UserSafe }).user.mustChangePassword).toBe(false);
      expect(flag).not.toHaveBeenCalled();
    });
  });
});
