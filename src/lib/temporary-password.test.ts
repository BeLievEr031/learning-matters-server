import { describe, expect, it } from 'vitest';
import { generateTemporaryPassword, TEMPORARY_PASSWORD_LENGTH } from './temporary-password.js';
import { passwordSchema } from '../modules/auth/auth.schemas.js';

describe('generateTemporaryPassword', () => {
  it('meets the password policy every time', () => {
    for (let i = 0; i < 200; i++) {
      const password = generateTemporaryPassword();
      expect(password).toHaveLength(TEMPORARY_PASSWORD_LENGTH);
      expect(passwordSchema.safeParse(password).success).toBe(true);
      expect(password).toMatch(/[@#$%&*]/);
      expect(password).not.toMatch(/[0O1lI]/);
    }
  });

  it('is different for every account', () => {
    const passwords = new Set(Array.from({ length: 500 }, () => generateTemporaryPassword()));
    expect(passwords.size).toBe(500);
  });
});
