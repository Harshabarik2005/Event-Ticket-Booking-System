import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);
const cost = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64, cost);
  return salt + ':' + key.toString('hex');
}

// Perform the same key derivation for an unknown email.
const unknownPassword = '0'.repeat(32) + ':' + '0'.repeat(128);

export async function matchesPassword(password, storedHash = unknownPassword) {
  const [salt, expected] = storedHash.split(':');
  const key = await deriveKey(password, salt, 64, cost);
  return timingSafeEqual(key, Buffer.from(expected, 'hex'));
}
