import { describe, it, expect, beforeAll } from 'vitest';
import { signJwt, verifyJwt, encryptJwe, decryptJwe } from '../src/utils/jwt.js';
import { JWTPayload } from 'jose';

describe('Token Exchange - Format Detection', () => {
  describe('JWS Token Detection', () => {
    it('should detect JWS token (3 parts)', async () => {
      const payload: JWTPayload = {
        sub: 'user-123',
        aud: 'original-client',
        scope: 'openid profile email'
      };

      const token = await signJwt(payload, 300);
      const parts = token.split('.');
      
      expect(parts).toHaveLength(3);
      expect(parts[0]).toBeTruthy(); // header
      expect(parts[1]).toBeTruthy(); // payload
      expect(parts[2]).toBeTruthy(); // signature
    });

    it('should verify JWS token and extract claims', async () => {
      const originalPayload: JWTPayload = {
        sub: 'user-456',
        aud: 'client-1',
        scope: 'read write'
      };

      const token = await signJwt(originalPayload, 300);
      
      // Simulate token exchange detection
      const parts = token.split('.');
      let extractedPayload: JWTPayload;
      
      if (parts.length === 3) {
        // JWS: verify
        extractedPayload = await verifyJwt(token);
      } else {
        throw new Error('Invalid token format');
      }

      expect(extractedPayload.sub).toBe(originalPayload.sub);
      expect(extractedPayload.aud).toBe(originalPayload.aud);
      expect(extractedPayload.scope).toBe(originalPayload.scope);
    });
  });

  describe('JWE Token Detection', () => {
    it('should detect JWE token (5 parts)', async () => {
      const payload: JWTPayload = {
        sub: 'user-789',
        aud: 'secure-client',
        scope: 'openid profile'
      };

      const token = await encryptJwe(payload);
      const parts = token.split('.');
      
      expect(parts).toHaveLength(5);
      expect(parts[0]).toBeTruthy(); // protected header
      expect(parts[1]).toBeTruthy(); // encrypted key
      expect(parts[2]).toBeTruthy(); // initialization vector
      expect(parts[3]).toBeTruthy(); // ciphertext
      expect(parts[4]).toBeTruthy(); // authentication tag
    });

    it('should decrypt JWE token and extract claims', async () => {
      const originalPayload: JWTPayload = {
        sub: 'user-321',
        aud: 'client-2',
        scope: 'admin delete'
      };

      const token = await encryptJwe(originalPayload);
      
      // Simulate token exchange detection
      const parts = token.split('.');
      let extractedPayload: JWTPayload;
      
      if (parts.length === 5) {
        // JWE: decrypt
        extractedPayload = await decryptJwe(token);
      } else {
        throw new Error('Invalid token format');
      }

      expect(extractedPayload.sub).toBe(originalPayload.sub);
      expect(extractedPayload.aud).toBe(originalPayload.aud);
      expect(extractedPayload.scope).toBe(originalPayload.scope);
    });
  });

  describe('Auto-detect Token Format (Token Exchange Simulation)', () => {
    async function processTokenExchange(subjectToken: string): Promise<JWTPayload> {
      const parts = subjectToken.split('.');
      
      if (parts.length === 5) {
        // JWE: decrypt
        return await decryptJwe(subjectToken);
      } else if (parts.length === 3) {
        // JWS: verify
        return await verifyJwt(subjectToken);
      } else {
        throw new Error('Invalid token format');
      }
    }

    it('should auto-detect and process JWS token', async () => {
      const payload: JWTPayload = {
        sub: 'user-jws',
        aud: 'client-jws',
        scope: 'openid'
      };

      const token = await signJwt(payload, 300);
      const extracted = await processTokenExchange(token);
      
      expect(extracted.sub).toBe('user-jws');
      expect(extracted.aud).toBe('client-jws');
    });

    it('should auto-detect and process JWE token', async () => {
      const payload: JWTPayload = {
        sub: 'user-jwe',
        aud: 'client-jwe',
        scope: 'profile email'
      };

      const token = await encryptJwe(payload);
      const extracted = await processTokenExchange(token);
      
      expect(extracted.sub).toBe('user-jwe');
      expect(extracted.aud).toBe('client-jwe');
    });

    it('should reject invalid token format (wrong part count)', async () => {
      const invalidToken = 'invalid.token';
      
      await expect(processTokenExchange(invalidToken)).rejects.toThrow('Invalid token format');
    });

    it('should reject token with 4 parts', async () => {
      const invalidToken = 'part1.part2.part3.part4';
      
      await expect(processTokenExchange(invalidToken)).rejects.toThrow('Invalid token format');
    });
  });

  describe('Token Exchange with Actor Token', () => {
    async function processTokenExchangeWithActor(
      subjectToken: string,
      actorToken?: string
    ): Promise<{ subject: JWTPayload; actor?: JWTPayload }> {
      const parts = subjectToken.split('.');
      let subjectPayload: JWTPayload;
      
      if (parts.length === 5) {
        subjectPayload = await decryptJwe(subjectToken);
      } else if (parts.length === 3) {
        subjectPayload = await verifyJwt(subjectToken);
      } else {
        throw new Error('Invalid subject token format');
      }

      let actorPayload: JWTPayload | undefined;
      if (actorToken) {
        const actorParts = actorToken.split('.');
        if (actorParts.length === 5) {
          actorPayload = await decryptJwe(actorToken);
        } else if (actorParts.length === 3) {
          actorPayload = await verifyJwt(actorToken);
        } else {
          throw new Error('Invalid actor token format');
        }
      }

      return { subject: subjectPayload, actor: actorPayload };
    }

    it('should process subject token without actor', async () => {
      const subjectPayload: JWTPayload = {
        sub: 'user-123',
        aud: 'client-1',
        scope: 'openid'
      };

      const subjectToken = await signJwt(subjectPayload, 300);
      const result = await processTokenExchangeWithActor(subjectToken);
      
      expect(result.subject.sub).toBe('user-123');
      expect(result.actor).toBeUndefined();
    });

    it('should process JWS subject with JWS actor', async () => {
      const subjectPayload: JWTPayload = {
        sub: 'user-123',
        aud: 'client-1',
        scope: 'openid'
      };

      const actorPayload: JWTPayload = {
        sub: 'service-456',
        aud: 'client-1',
        scope: 'impersonate'
      };

      const subjectToken = await signJwt(subjectPayload, 300);
      const actorToken = await signJwt(actorPayload, 300);
      
      const result = await processTokenExchangeWithActor(subjectToken, actorToken);
      
      expect(result.subject.sub).toBe('user-123');
      expect(result.actor?.sub).toBe('service-456');
    });

    it('should process JWE subject with JWE actor', async () => {
      const subjectPayload: JWTPayload = {
        sub: 'user-789',
        aud: 'client-2',
        scope: 'profile'
      };

      const actorPayload: JWTPayload = {
        sub: 'service-999',
        aud: 'client-2',
        scope: 'delegate'
      };

      const subjectToken = await encryptJwe(subjectPayload);
      const actorToken = await encryptJwe(actorPayload);
      
      const result = await processTokenExchangeWithActor(subjectToken, actorToken);
      
      expect(result.subject.sub).toBe('user-789');
      expect(result.actor?.sub).toBe('service-999');
    });

    it('should process JWS subject with JWE actor (mixed)', async () => {
      const subjectPayload: JWTPayload = {
        sub: 'user-111',
        aud: 'client-3',
        scope: 'openid'
      };

      const actorPayload: JWTPayload = {
        sub: 'service-222',
        aud: 'client-3',
        scope: 'admin'
      };

      const subjectToken = await signJwt(subjectPayload, 300);
      const actorToken = await encryptJwe(actorPayload);
      
      const result = await processTokenExchangeWithActor(subjectToken, actorToken);
      
      expect(result.subject.sub).toBe('user-111');
      expect(result.actor?.sub).toBe('service-222');
    });

    it('should process JWE subject with JWS actor (mixed)', async () => {
      const subjectPayload: JWTPayload = {
        sub: 'user-333',
        aud: 'client-4',
        scope: 'email'
      };

      const actorPayload: JWTPayload = {
        sub: 'service-444',
        aud: 'client-4',
        scope: 'read'
      };

      const subjectToken = await encryptJwe(subjectPayload);
      const actorToken = await signJwt(actorPayload, 300);
      
      const result = await processTokenExchangeWithActor(subjectToken, actorToken);
      
      expect(result.subject.sub).toBe('user-333');
      expect(result.actor?.sub).toBe('service-444');
    });
  });

  describe('Token Exchange - Issuing New Token', () => {
    it('should issue new token with preserved subject', async () => {
      const originalPayload: JWTPayload = {
        sub: 'user-555',
        aud: 'original-client',
        scope: 'openid profile'
      };

      const subjectToken = await signJwt(originalPayload, 300);
      const extracted = await verifyJwt<JWTPayload>(subjectToken);
      
      // Issue new token with same subject but different audience
      const newPayload: JWTPayload = {
        sub: extracted.sub,
        aud: 'new-client',
        scope: extracted.scope
      };

      const newToken = await signJwt(newPayload, 300);
      const newVerified = await verifyJwt<JWTPayload>(newToken);
      
      expect(newVerified.sub).toBe(extracted.sub);
      expect(newVerified.aud).toBe('new-client');
      expect(newVerified.scope).toBe(extracted.scope);
    });

    it('should issue new token with actor claim', async () => {
      const subjectPayload: JWTPayload = {
        sub: 'user-666',
        aud: 'client-1',
        scope: 'openid'
      };

      const actorPayload: JWTPayload = {
        sub: 'service-777',
        aud: 'client-1'
      };

      const subjectToken = await signJwt(subjectPayload, 300);
      const actorToken = await signJwt(actorPayload, 300);
      
      const extractedSubject = await verifyJwt<JWTPayload>(subjectToken);
      const extractedActor = await verifyJwt<JWTPayload>(actorToken);
      
      // Issue new token with actor claim
      const newPayload: JWTPayload = {
        sub: extractedSubject.sub,
        aud: 'new-client',
        scope: extractedSubject.scope,
        act: { sub: extractedActor.sub }
      };

      const newToken = await signJwt(newPayload, 300);
      const newVerified = await verifyJwt<JWTPayload>(newToken);
      
      expect(newVerified.sub).toBe('user-666');
      expect(newVerified.act).toEqual({ sub: 'service-777' });
    });
  });
});
