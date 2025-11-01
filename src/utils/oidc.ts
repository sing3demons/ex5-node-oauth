import { JWTPayload } from 'jose';

export function shouldIssueIdToken(scopes: string[]): boolean {
  return scopes.includes('openid');
}

export function shouldIssueRefreshToken(scopes: string[]): boolean {
  return scopes.includes('offline_access');
}

export type MinimalUser = {
  username: string;
  email: string;
  email_verified: boolean;
  updated_at: Date;
};

export function buildIdTokenPayload(params: {
  sub: string;
  aud: string;
  nonce?: string;
  iat: number;
  scopes: string[];
  user?: MinimalUser | null;
}): JWTPayload {
  const { sub, aud, nonce, iat, scopes, user } = params;
  const payload: JWTPayload = { sub, aud, iat };
  if (nonce) (payload as any).nonce = nonce;

  if (scopes.includes('profile') && user) {
    (payload as any).preferred_username = user.username;
    (payload as any).updated_at = Math.floor(new Date(user.updated_at).getTime() / 1000);
  }
  if (scopes.includes('email') && user) {
    (payload as any).email = user.email;
    (payload as any).email_verified = !!user.email_verified;
  }

  return payload;
}
