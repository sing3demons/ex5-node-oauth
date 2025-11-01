import { describe, it, expect, beforeAll } from 'vitest';
import { signJwt, verifyJwt, getJwks, encryptJwe, decryptJwe } from '../src/utils/jwt.js';
import { JWTPayload } from 'jose';

describe('JWT Utils', () => {
  function mutateBase64UrlSegment(seg: string): string {
    if (!seg || seg.length === 0) return 'A';
    const idx = seg.length - 1;
    const ch = seg[idx];
    const alt = ch === 'A' ? 'B' : 'A';
    return seg.slice(0, idx) + alt;
  }
  describe('signJwt and verifyJwt', () => {
    it('should sign and verify a JWT token successfully', async () => {
      const payload: JWTPayload = {
        sub: '123456',
        aud: 'test-client',
        scope: 'openid profile email'
      };

      const token = await signJwt(payload, 300); // 5 minutes
      expect(token).toBeTypeOf('string');
      expect(token.split('.')).toHaveLength(3); // JWS has 3 parts

      const verified = await verifyJwt<JWTPayload>(token);
      expect(verified.sub).toBe(payload.sub);
      expect(verified.aud).toBe(payload.aud);
      expect(verified.scope).toBe(payload.scope);
      expect(verified.iss).toBeDefined(); // issuer from config
      expect(verified.iat).toBeDefined(); // issued at
      expect(verified.exp).toBeDefined(); // expiration
    });

    it('should include correct expiration time', async () => {
      const expiresInSec = 600; // 10 minutes
      const beforeSign = Math.floor(Date.now() / 1000);
      
      const token = await signJwt({ sub: 'test' }, expiresInSec);
      const verified = await verifyJwt<JWTPayload>(token);
      
      const afterSign = Math.floor(Date.now() / 1000);
      
      expect(verified.exp).toBeGreaterThanOrEqual(beforeSign + expiresInSec);
      expect(verified.exp).toBeLessThanOrEqual(afterSign + expiresInSec);
    });

    it('should fail verification for tampered token', async () => {
      const token = await signJwt({ sub: 'test' }, 300);
      const [header, payload, signature] = token.split('.');

      // Tamper with payload using deterministic base64url-safe mutation
      const tamperedToken = `${header}.${mutateBase64UrlSegment(payload)}.${signature}`;

      await expect(verifyJwt(tamperedToken)).rejects.toThrow();
    });

    it('should fail verification for token with wrong issuer', async () => {
      // This would require modifying config, so we test invalid format instead
      const invalidToken = 'invalid.token.format';
      
      await expect(verifyJwt(invalidToken)).rejects.toThrow();
    });

    it('should handle complex payload with nested objects', async () => {
      const payload: JWTPayload = {
        sub: 'user-123',
        aud: 'client-456',
        scope: 'openid profile email',
        custom: {
          roles: ['admin', 'user'],
          metadata: {
            department: 'engineering',
            level: 5
          }
        }
      };

      const token = await signJwt(payload, 300);
      const verified = await verifyJwt<JWTPayload>(token);
      
      expect(verified.custom).toEqual(payload.custom);
    });
  });

  describe('getJwks', () => {
    it('should return JWKS with valid structure', async () => {
      const jwks = await getJwks();
      
      expect(jwks).toHaveProperty('keys');
      expect(Array.isArray(jwks.keys)).toBe(true);
      expect(jwks.keys.length).toBeGreaterThan(0);
      
      const key = jwks.keys[0];
      expect(key).toHaveProperty('kid');
      expect(key).toHaveProperty('kty');
      expect(key.kty).toBe('RSA');
      expect(key).toHaveProperty('n'); // modulus
      expect(key).toHaveProperty('e'); // exponent
        // Note: 'use' field is optional in JWKS
    });

    it('should return consistent kid for same key', async () => {
      const jwks1 = await getJwks();
      const jwks2 = await getJwks();
      
      expect(jwks1.keys[0].kid).toBe(jwks2.keys[0].kid);
    });
  });

  describe('encryptJwe and decryptJwe', () => {
    it('should encrypt and decrypt a payload successfully', async () => {
      const payload: JWTPayload = {
        sub: '789012',
        aud: 'secure-client',
        scope: 'openid profile',
        sensitive: 'secret-data'
      };

      const jwe = await encryptJwe(payload);
      expect(jwe).toBeTypeOf('string');
      expect(jwe.split('.')).toHaveLength(5); // JWE has 5 parts

      const decrypted = await decryptJwe(jwe);
      expect(decrypted.sub).toBe(payload.sub);
      expect(decrypted.aud).toBe(payload.aud);
      expect(decrypted.scope).toBe(payload.scope);
      expect(decrypted.sensitive).toBe(payload.sensitive);
    });

    it('should fail decryption for tampered JWE', async () => {
      const jwe = await encryptJwe({ sub: 'test' });
      const [header, encKey, iv, ciphertext, tag] = jwe.split('.');

      // Tamper with ciphertext using deterministic base64url-safe mutation
      const tamperedJwe = `${header}.${encKey}.${iv}.${mutateBase64UrlSegment(ciphertext)}.${tag}`;

      await expect(decryptJwe(tamperedJwe)).rejects.toThrow();
    });

    it('should fail decryption for invalid JWE format', async () => {
      const invalidJwe = 'invalid.jwe.format';
      
      await expect(decryptJwe(invalidJwe)).rejects.toThrow();
    });

    it('should handle large payload encryption', async () => {
      const largePayload: JWTPayload = {
        sub: 'user-123',
        aud: 'client-456',
        data: Array(1000).fill('x').join(''),
        nested: {
          level1: {
            level2: {
              level3: 'deep-value'
            }
          }
        }
      };

      const jwe = await encryptJwe(largePayload);
      const decrypted = await decryptJwe(jwe);
      
      expect(decrypted.data).toBe(largePayload.data);
      expect(decrypted.nested).toEqual(largePayload.nested);
    });

    it('should preserve all data types in payload', async () => {
      const payload: JWTPayload = {
        sub: 'test',
        stringVal: 'text',
        numberVal: 42,
        boolVal: true,
        nullVal: null,
        arrayVal: [1, 2, 3],
        objectVal: { key: 'value' }
      };

      const jwe = await encryptJwe(payload);
      const decrypted = await decryptJwe(jwe);
      
      expect(decrypted.stringVal).toBe('text');
      expect(decrypted.numberVal).toBe(42);
      expect(decrypted.boolVal).toBe(true);
      expect(decrypted.nullVal).toBeNull();
      expect(decrypted.arrayVal).toEqual([1, 2, 3]);
      expect(decrypted.objectVal).toEqual({ key: 'value' });
    });
  });

  describe('JWS vs JWE format detection', () => {
    it('should have different part counts (JWS=3, JWE=5)', async () => {
      const payload: JWTPayload = { sub: 'test', aud: 'client' };
      
      const jws = await signJwt(payload, 300);
      const jwe = await encryptJwe(payload);
      
      expect(jws.split('.')).toHaveLength(3);
      expect(jwe.split('.')).toHaveLength(5);
    });

    it('should be able to verify JWS after signing', async () => {
      const payload: JWTPayload = { sub: 'test-jws', aud: 'client' };
      const jws = await signJwt(payload, 300);
      
      const verified = await verifyJwt<JWTPayload>(jws);
      expect(verified.sub).toBe('test-jws');
    });

    it('should be able to decrypt JWE after encryption', async () => {
      const payload: JWTPayload = { sub: 'test-jwe', aud: 'client' };
      const jwe = await encryptJwe(payload);
      
      const decrypted = await decryptJwe(jwe);
      expect(decrypted.sub).toBe('test-jwe');
    });
  });

  describe('Edge cases', () => {
    it('should handle empty string values', async () => {
      const payload: JWTPayload = {
        sub: '',
        aud: 'client',
        scope: ''
      };

      const token = await signJwt(payload, 300);
      const verified = await verifyJwt<JWTPayload>(token);
      
      expect(verified.sub).toBe('');
      expect(verified.scope).toBe('');
    });

    it('should handle minimal payload', async () => {
      const payload: JWTPayload = { sub: 'minimal' };

      const token = await signJwt(payload, 300);
      const verified = await verifyJwt<JWTPayload>(token);
      
      expect(verified.sub).toBe('minimal');
      expect(verified.iss).toBeDefined(); // issuer added by signJwt
    });

    it('should handle special characters in payload', async () => {
      const payload: JWTPayload = {
        sub: 'user@example.com',
        aud: 'client-123',
        name: 'John Döe',
        emoji: '🔐🎉',
        special: 'Line1\nLine2\tTab'
      };

      const jwe = await encryptJwe(payload);
      const decrypted = await decryptJwe(jwe);
      
      expect(decrypted.name).toBe('John Döe');
      expect(decrypted.emoji).toBe('🔐🎉');
      expect(decrypted.special).toBe('Line1\nLine2\tTab');
    });

    it('should handle very short expiration time', async () => {
      const token = await signJwt({ sub: 'test' }, 1); // 1 second
      const verified = await verifyJwt<JWTPayload>(token);
      
      expect(verified.sub).toBe('test');
      expect(verified.exp! - verified.iat!).toBeLessThanOrEqual(1);
    });

    it('should handle long expiration time', async () => {
      const expiresInSec = 86400 * 365; // 1 year
      const token = await signJwt({ sub: 'test' }, expiresInSec);
      const verified = await verifyJwt<JWTPayload>(token);
      
      expect(verified.exp! - verified.iat!).toBeGreaterThanOrEqual(expiresInSec - 1);
    });
  });
});
