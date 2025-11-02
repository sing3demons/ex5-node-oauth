import { Router, Request, Response } from 'express';
import { config } from '../config/env.js';
import { getJwks, verifyJwt, decryptJwe } from '../utils/jwt.js';
import { getDb } from '../utils/db.js';
import { UsersRepo } from '../repositories/usersRepo.js';
import { ObjectId } from 'mongodb';

export function oidcRouter() {
  const r = Router();

  r.get('/.well-known/openid-configuration', (_req: Request, res: Response) => {
    const issuer = config.oidc.issuer;
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      userinfo_endpoint: `${issuer}/userinfo`,
      jwks_uri: `${issuer}/.well-known/jwks.json`,
      response_types_supported: ['code'],
      response_modes_supported: ['query', 'fragment', 'form_post'],
      grant_types_supported: ['authorization_code', 'refresh_token', 'client_credentials', 'urn:ietf:params:oauth:grant-type:token-exchange'],
      id_token_signing_alg_values_supported: ['RS256'],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
      code_challenge_methods_supported: ['S256', 'plain'],
      scopes_supported: config.oidc.supportedScopes
    });
  });

  r.get('/.well-known/jwks.json', async (_req: Request, res: Response) => {
    const jwks = await getJwks();
    res.json(jwks);
  });

  // OIDC UserInfo Endpoint
  // RFC 8414/ OIDC Core: Supports GET and POST, requires Bearer access_token
  async function handleUserInfo(req: Request, res: Response) {
    try {
      const auth = req.headers.authorization || '';
      const m = auth.match(/^Bearer\s+(.+)$/i);
      if (!m) return res.status(401).json({ error: 'invalid_token', error_description: 'Bearer token required' });
      const token = m[1];

      // Accept both JWS (3 parts) and JWE (5 parts)
      const parts = token.split('.');
      let payload: any;
      if (parts.length === 5) {
        payload = await decryptJwe(token);
      } else if (parts.length === 3) {
        payload = await verifyJwt(token);
      } else {
        return res.status(401).json({ error: 'invalid_token', error_description: 'invalid token format' });
      }

      if (!payload?.sub) {
        return res.status(401).json({ error: 'invalid_token', error_description: 'missing sub' });
      }

      const db = getDb();
      const users = new UsersRepo(db);
      let userDoc = null as any;
      const sub: string = payload.sub;
      // Try ObjectId if sub looks like a 24-hex string
      if (/^[a-fA-F0-9]{24}$/.test(sub)) {
        try {
          userDoc = await users.col().findOne({ _id: new ObjectId(sub) } as any);
        } catch {}
      }
      if (!userDoc) {
        // Fallback: try by username equal to sub
        userDoc = await users.col().findOne({ username: sub } as any);
      }
      if (!userDoc || userDoc.status !== 'active') {
        return res.status(403).json({ error: 'access_denied' });
      }

      // Determine scopes from access token (space-delimited)
      const scopeStr: string = payload.scope || '';
      const scopes = scopeStr.split(' ').filter(Boolean);

      // Build claims filtered by scopes
      const claims: any = { sub: payload.sub };
      if (scopes.includes('profile')) {
        claims.preferred_username = userDoc.username;
        claims.updated_at = Math.floor(new Date(userDoc.updated_at).getTime() / 1000);
      }
      if (scopes.includes('email')) {
        claims.email = userDoc.email;
        claims.email_verified = !!userDoc.email_verified;
      }

      // Per spec, if only openid, sub may be the only claim
      res.json(claims);
    } catch (err) {
      console.error('userinfo error:', err);
      res.status(401).json({ error: 'invalid_token' });
    }
  }

  r.get('/userinfo', handleUserInfo);
  r.post('/userinfo', handleUserInfo);

  return r;
}
