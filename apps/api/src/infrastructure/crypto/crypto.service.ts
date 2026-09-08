import { Inject, Injectable } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { AppEnv, ENV } from '../config/env';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Symmetric encryption for platform access tokens at rest.
 *
 * Tokens issued by Nuvemshop do not expire, so a database dump would otherwise
 * hand an attacker permanent write access to the customer's store. AES-256-GCM
 * gives us confidentiality plus tamper detection; the key lives only in
 * ENCRYPTION_KEY.
 *
 * Stored format: `v1.<iv>.<authTag>.<ciphertext>`, all base64url.
 */
@Injectable()
export class CryptoService {
  private readonly key: Buffer;

  constructor(@Inject(ENV) env: AppEnv) {
    this.key = Buffer.from(env.ENCRYPTION_KEY, 'hex');
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    return [
      'v1',
      iv.toString('base64url'),
      tag.toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  decrypt(payload: string): string {
    // Check the arity rather than the truthiness of each part: encrypting an
    // empty string yields an empty (but perfectly valid) ciphertext segment.
    const parts = payload.split('.');
    if (parts.length !== 4) {
      throw new Error('Malformed ciphertext');
    }

    const [version, ivPart, tagPart, dataPart] = parts;
    if (version !== 'v1' || !ivPart || !tagPart) {
      throw new Error('Malformed ciphertext');
    }

    const iv = Buffer.from(ivPart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new Error('Malformed ciphertext');
    }

    const decipher = createDecipheriv(ALGORITHM, this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(Buffer.from(dataPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /** Constant-time comparison for signatures and one-time tokens. */
  static safeEquals(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  }
}
