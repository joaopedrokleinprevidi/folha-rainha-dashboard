import { randomBytes } from 'node:crypto';
import type { AppEnv } from '../config/env';
import { CryptoService } from './crypto.service';

/**
 * This service guards the platform access token at rest. Nuvemshop tokens do
 * not expire, so a decrypt bug is a silent lockout and a missing-integrity
 * check is a database dump turning into store write access.
 */

const KEY_A = 'a'.repeat(64);
const KEY_B = randomBytes(32).toString('hex');

function serviceWith(key: string): CryptoService {
  return new CryptoService({ ENCRYPTION_KEY: key } as AppEnv);
}

/** Splits `v1.<iv>.<tag>.<data>` so a single segment can be corrupted. */
function parts(payload: string): [string, string, string, string] {
  const segments = payload.split('.');
  expect(segments).toHaveLength(4);
  return segments as [string, string, string, string];
}

/** Flips one bit of a base64url segment so the bytes really do change. */
function corrupt(segment: string): string {
  const bytes = Buffer.from(segment, 'base64url');
  bytes[0] ^= 0x01;
  return bytes.toString('base64url');
}

describe('CryptoService', () => {
  let crypto: CryptoService;

  beforeEach(() => {
    crypto = serviceWith(KEY_A);
  });

  describe('round trip', () => {
    it('decrypts back to the exact plaintext', () => {
      const token = 'e4b1c0f2a9d84c37b6e1f0a2c5d78931';
      expect(crypto.decrypt(crypto.encrypt(token))).toBe(token);
    });

    it('survives an empty string', () => {
      expect(crypto.decrypt(crypto.encrypt(''))).toBe('');
    });

    it('survives multi-byte UTF-8 (the store name reaches here too)', () => {
      const plaintext = 'Loja Folha Rainha — “Luz que vem da floresta” · São Paulo';
      expect(crypto.decrypt(crypto.encrypt(plaintext))).toBe(plaintext);
    });

    it('survives a long payload', () => {
      const plaintext = randomBytes(4096).toString('hex');
      expect(crypto.decrypt(crypto.encrypt(plaintext))).toBe(plaintext);
    });

    it('emits the documented v1.<iv>.<tag>.<data> envelope', () => {
      const [version, iv, tag, data] = parts(crypto.encrypt('token'));
      expect(version).toBe('v1');
      expect(Buffer.from(iv, 'base64url')).toHaveLength(12);
      expect(Buffer.from(tag, 'base64url')).toHaveLength(16);
      expect(data.length).toBeGreaterThan(0);
    });

    it('is base64url, so the ciphertext is safe in a URL or a cookie', () => {
      const payload = crypto.encrypt(randomBytes(64).toString('hex'));
      expect(payload).toMatch(/^v1(\.[A-Za-z0-9_-]+){3}$/);
    });
  });

  describe('nondeterminism', () => {
    it('produces a different ciphertext every time for the same plaintext', () => {
      const plaintext = 'same-token-every-time';
      const first = crypto.encrypt(plaintext);
      const second = crypto.encrypt(plaintext);

      expect(first).not.toBe(second);
      expect(crypto.decrypt(first)).toBe(plaintext);
      expect(crypto.decrypt(second)).toBe(plaintext);
    });

    it('uses a fresh IV on each call', () => {
      const ivs = new Set(
        Array.from({ length: 25 }, () => parts(crypto.encrypt('token'))[1]),
      );
      expect(ivs.size).toBe(25);
    });
  });

  describe('tamper detection', () => {
    it('throws when the ciphertext body is altered', () => {
      const [version, iv, tag, data] = parts(crypto.encrypt('access-token'));
      const tampered = [version, iv, tag, corrupt(data)].join('.');
      expect(() => crypto.decrypt(tampered)).toThrow();
    });

    it('throws when the auth tag is altered', () => {
      const [version, iv, tag, data] = parts(crypto.encrypt('access-token'));
      const tampered = [version, iv, corrupt(tag), data].join('.');
      expect(() => crypto.decrypt(tampered)).toThrow();
    });

    it('throws when the IV is altered', () => {
      const [version, iv, tag, data] = parts(crypto.encrypt('access-token'));
      const tampered = [version, corrupt(iv), tag, data].join('.');
      expect(() => crypto.decrypt(tampered)).toThrow();
    });

    it('throws when two ciphertexts are spliced together', () => {
      const [, ivA, tagA] = parts(crypto.encrypt('token-a'));
      const [, , , dataB] = parts(crypto.encrypt('token-b-which-is-longer'));
      expect(() => crypto.decrypt(['v1', ivA, tagA, dataB].join('.'))).toThrow();
    });

    it('throws for a payload encrypted under a different key', () => {
      const other = serviceWith(KEY_B);
      expect(() => crypto.decrypt(other.encrypt('token'))).toThrow();
    });
  });

  describe('malformed input', () => {
    it.each([
      ['empty string', ''],
      ['no separators', 'not-a-ciphertext'],
      ['too few segments', 'v1.abc.def'],
      ['unknown version', 'v2.abc.def.ghi'],
      ['blank segments', 'v1...'],
    ])('rejects %s', (_label, payload) => {
      expect(() => crypto.decrypt(payload)).toThrow('Malformed ciphertext');
    });

    it('rejects an IV of the wrong length before touching the cipher', () => {
      const [, , tag, data] = parts(crypto.encrypt('token'));
      const shortIv = randomBytes(8).toString('base64url');
      expect(() => crypto.decrypt(['v1', shortIv, tag, data].join('.'))).toThrow(
        'Malformed ciphertext',
      );
    });

    it('rejects an auth tag of the wrong length', () => {
      const [, iv, , data] = parts(crypto.encrypt('token'));
      const shortTag = randomBytes(8).toString('base64url');
      expect(() => crypto.decrypt(['v1', iv, shortTag, data].join('.'))).toThrow(
        'Malformed ciphertext',
      );
    });
  });

  describe('safeEquals', () => {
    it('is true for identical strings', () => {
      expect(CryptoService.safeEquals('abc123', 'abc123')).toBe(true);
    });

    it('is false for different strings of the same length', () => {
      expect(CryptoService.safeEquals('abc123', 'abc124')).toBe(false);
    });

    it('is false — and does not throw — for different lengths', () => {
      expect(CryptoService.safeEquals('abc', 'abcdef')).toBe(false);
      expect(CryptoService.safeEquals('', 'x')).toBe(false);
    });

    it('is true for two empty strings', () => {
      expect(CryptoService.safeEquals('', '')).toBe(true);
    });
  });
});
