import { describe, it, expect } from 'vitest';
import { buildIdTokenPayload, shouldIssueIdToken, shouldIssueRefreshToken } from '../src/utils/oidc.js';

describe('OIDC utils', () => {
  describe('scope gating', () => {
    it('should issue id_token only when openid is present', () => {
      expect(shouldIssueIdToken(['openid'])).toBe(true);
      expect(shouldIssueIdToken(['profile', 'email'])).toBe(false);
      expect(shouldIssueIdToken([])).toBe(false);
    });

    it('should issue refresh_token only when offline_access is present', () => {
      expect(shouldIssueRefreshToken(['offline_access'])).toBe(true);
      expect(shouldIssueRefreshToken(['openid', 'profile'])).toBe(false);
      expect(shouldIssueRefreshToken([])).toBe(false);
    });
  });

  describe('buildIdTokenPayload', () => {
    const base = {
      sub: 'user123',
      aud: 'client123',
      iat: Math.floor(Date.now() / 1000)
    };

    const user = {
      username: 'alice',
      email: 'alice@example.com',
      email_verified: true,
      updated_at: new Date()
    };

    it('should include only base claims without profile/email scopes', () => {
      const p = buildIdTokenPayload({ ...base, scopes: ['openid'], user });
      expect(p.sub).toBe(base.sub);
      expect(p.aud).toBe(base.aud);
      expect((p as any).preferred_username).toBeUndefined();
      expect((p as any).email).toBeUndefined();
    });

    it('should include profile claims when scope has profile', () => {
      const p = buildIdTokenPayload({ ...base, scopes: ['openid', 'profile'], user });
      expect((p as any).preferred_username).toBe('alice');
      expect(typeof (p as any).updated_at).toBe('number');
    });

    it('should include email claims when scope has email', () => {
      const p = buildIdTokenPayload({ ...base, scopes: ['openid', 'email'], user });
      expect((p as any).email).toBe('alice@example.com');
      expect((p as any).email_verified).toBe(true);
    });

    it('should include both profile and email claims when both scopes present', () => {
      const p = buildIdTokenPayload({ ...base, scopes: ['openid', 'profile', 'email'], user });
      expect((p as any).preferred_username).toBe('alice');
      expect((p as any).email).toBe('alice@example.com');
    });
  });
});
