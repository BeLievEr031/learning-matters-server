import { randomInt } from 'node:crypto';

// No look-alike characters (0/O, 1/l/I) so the password can be read out or typed from paper.
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '@#$%&*';
const ALL = UPPER + LOWER + DIGITS + SYMBOLS;

/** Length of generated temporary passwords (meets the 12-character password policy). */
export const TEMPORARY_PASSWORD_LENGTH = 14;

const pick = (chars: string) => chars.charAt(randomInt(chars.length));

/**
 * A random one-time password for a new account (cryptographically secure), with
 * at least one upper-case letter, lower-case letter, digit and symbol. The user
 * must replace it at first login.
 */
export function generateTemporaryPassword(length = TEMPORARY_PASSWORD_LENGTH): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < length) chars.push(pick(ALL));
  // Fisher–Yates shuffle so the guaranteed characters aren't always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const a = chars[i];
    const b = chars[j];
    if (a !== undefined && b !== undefined) {
      chars[i] = b;
      chars[j] = a;
    }
  }
  return chars.join('');
}
