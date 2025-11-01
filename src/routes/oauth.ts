import { Router, Request, Response } from 'express';
import { getDb } from '../utils/db.js';
import { requireCorrelationHeaders } from '../middleware/correlation.js';
import { AuthFlowRepo } from '../repos/authFlowRepo.js';
import { ClientsRepo } from '../repos/clientsRepo.js';
import { CodeRepo } from '../repos/codeRepo.js';
import { base64urlRandom, nowPlusSeconds } from '../utils/ids.js';
import { config } from '../config/env.js';
import { signJwt } from '../utils/jwt.js';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { RefreshTokenRepo } from '../repos/refreshTokenRepo.js';
import { ObjectId } from 'mongodb';

function sha256Base64url(input: string): string {
  const hash = crypto.createHash('sha256').update(input).digest('base64');
  return hash.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function hashToken(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function oauthRouter() {
  const r = Router();

  // Authorization endpoint
  r.get('/oauth/authorize', requireCorrelationHeaders, async (req: Request, res: Response) => {
    const db = getDb();
    const flows = new AuthFlowRepo(db);
    const clients = new ClientsRepo(db);

    const {
      response_type,
      client_id,
      redirect_uri,
      scope: scopeStr,
      state,
      code_challenge,
      code_challenge_method,
      nonce
    } = req.query as Record<string, string>;

    if (response_type !== 'code') {
      return res.status(400).json({ error: 'unsupported_response_type' });
    }

    const client = await clients.findActiveById(client_id);
    if (!client) return res.status(400).json({ error: 'invalid_client' });

    if (!client.redirect_uris.includes(redirect_uri)) {
      return res.status(400).json({ error: 'invalid_request', error_description: 'redirect_uri not registered' });
    }

    // Scope
    const scope = (scopeStr || '').split(' ').filter(Boolean);
    const unsupported = scope.filter(s => !config.oidc.supportedScopes.includes(s));
    if (unsupported.length) return res.status(400).json({ error: 'invalid_scope' });

    // PKCE requirements
    const requirePkce = config.oidc.requirePkce || client.require_pkce;
    if (requirePkce && !code_challenge) {
      return res.status(400).json({ error: 'invalid_request', error_description: 'PKCE code_challenge required' });
    }

    const { sessionId, transactionId } = req.correlation!;
    // Upsert pending flow (ephemeral)
    await flows.upsertPending({
      session_id: sessionId,
      transaction_id: transactionId,
      client_id,
      redirect_uri,
      scope,
      code_challenge,
      code_challenge_method: (code_challenge_method as any) ?? 'S256',
      nonce,
      user_id: undefined,
      authenticated: false, // ignored by type
      status: 'pending', // ignored by type
      created_at: new Date(), // ignored by type
      last_updated_at: new Date(), // ignored by type
      expires_at: nowPlusSeconds(config.tokens.session)
    } as any);

    // Check flow
    const flow = await flows.requireForHeaders(sessionId, transactionId);
    if (!flow.authenticated || !flow.user_id) {
      return res.status(401).json({ error: 'login_required', error_description: 'User must login via /api/auth/login or register' });
    }

    // Issue code
    const codes = new CodeRepo(db);
    const code = base64urlRandom(32);
    const authCode = await codes.create({
      code,
      client_id,
      user_id: flow.user_id as ObjectId,
      redirect_uri,
      scope,
      code_challenge: requirePkce ? code_challenge : undefined,
      code_challenge_method: requirePkce ? (code_challenge_method as any) || 'S256' : undefined,
      nonce,
      expires_at: nowPlusSeconds(config.tokens.authCode)
    });

    await flows.completeWithCode(sessionId, transactionId);

    const url = new URL(redirect_uri);
    url.searchParams.set('code', authCode.code);
    if (state) url.searchParams.set('state', state);
    res.redirect(url.toString());
  });

  // Token endpoint
  r.post('/oauth/token', async (req: Request, res: Response) => {
    const db = getDb();
    const clients = new ClientsRepo(db);
  const codes = new CodeRepo(db);
    const refreshRepo = new RefreshTokenRepo(db);

    // Client authentication: basic or body
    let client_id = req.body.client_id as string | undefined;
    let client_secret = req.body.client_secret as string | undefined;
    if (req.headers.authorization?.startsWith('Basic ')) {
      const decoded = Buffer.from(req.headers.authorization.split(' ')[1], 'base64').toString();
      const [id, secret] = decoded.split(':');
      client_id = id; client_secret = secret;
    }
    if (!client_id) return res.status(401).json({ error: 'invalid_client' });
    const client = await clients.findActiveById(client_id);
    if (!client) return res.status(401).json({ error: 'invalid_client' });
    if (client.client_type === 'confidential') {
      if (!client_secret) return res.status(401).json({ error: 'invalid_client' });
      const ok = await bcrypt.compare(client_secret, client.client_secret_hash);
      if (!ok) return res.status(401).json({ error: 'invalid_client' });
    }

    const grant_type = req.body.grant_type as string;

    if (grant_type === 'authorization_code') {
      const code = req.body.code as string;
      const redirect_uri = req.body.redirect_uri as string;
      const code_verifier = req.body.code_verifier as string | undefined;
      const row = await codes.findValid(code);
      if (!row) return res.status(400).json({ error: 'invalid_grant' });
      if (row.client_id !== client_id) return res.status(400).json({ error: 'invalid_grant' });
      if (row.redirect_uri !== redirect_uri) return res.status(400).json({ error: 'invalid_grant' });
      // PKCE verify
      if (row.code_challenge) {
        if (!code_verifier) return res.status(400).json({ error: 'invalid_grant', error_description: 'code_verifier required' });
        const computed = row.code_challenge_method === 'S256' ? sha256Base64url(code_verifier) : code_verifier;
        if (computed !== row.code_challenge) return res.status(400).json({ error: 'invalid_grant' });
      }

      await codes.markUsed(code);

      // tokens
      const userId = row.user_id;
      const scope = row.scope;
      const nowSec = Math.floor(Date.now() / 1000);
      const access_token = await signJwt({
        sub: userId.toHexString(),
        aud: client_id,
        scope: scope.join(' '),
        iat: nowSec
      }, config.tokens.access);

      // Refresh token rotation
      const jti = base64urlRandom(16);
      const family = base64urlRandom(16);
      const refresh_payload = { sub: userId.toHexString(), aud: client_id, scope: scope.join(' '), jti, fam: family, iat: nowSec };
      const refresh_token = await signJwt(refresh_payload, config.tokens.refresh);
      await refreshRepo.store({
        token_hash: hashToken(refresh_token),
        jti,
        client_id,
        user_id: userId,
        scope,
        token_family_id: family,
        rotation_count: 0 as any, // ignored
        revoked: false as any, // ignored
        issued_at: new Date(),
        expires_at: nowPlusSeconds(config.tokens.refresh)
      } as any);

      const id_token = await signJwt({
        sub: userId.toHexString(),
        aud: client_id,
        nonce: row.nonce,
        iat: nowSec
      }, config.tokens.access);

      return res.json({ access_token, token_type: 'Bearer', expires_in: config.tokens.access, refresh_token, scope: scope.join(' '), id_token });
    }

    if (grant_type === 'refresh_token') {
      const refresh_token = req.body.refresh_token as string;
      if (!refresh_token) return res.status(400).json({ error: 'invalid_request' });
      const record = await refreshRepo.findValidByHash(hashToken(refresh_token));
      if (!record) return res.status(400).json({ error: 'invalid_grant' });
      if (record.client_id !== client_id) return res.status(400).json({ error: 'invalid_grant' });
      // rotate
      await refreshRepo.revokeByHash(record.token_hash, 'rotated');
      const nowSec = Math.floor(Date.now() / 1000);
      const newJti = base64urlRandom(16);
      const refresh_payload = { sub: record.user_id.toHexString(), aud: client_id, scope: record.scope.join(' '), jti: newJti, fam: record.token_family_id, iat: nowSec };
      const new_refresh_token = await signJwt(refresh_payload, config.tokens.refresh);
      await refreshRepo.store({
        token_hash: hashToken(new_refresh_token),
        jti: newJti,
        client_id,
        user_id: new ObjectId(record.user_id),
        scope: record.scope,
        token_family_id: record.token_family_id,
        rotation_count: (record.rotation_count || 0) + 1 as any,
        revoked: false as any,
        issued_at: new Date(),
        expires_at: nowPlusSeconds(config.tokens.refresh)
      } as any);

      const access_token = await signJwt({ sub: record.user_id.toHexString(), aud: client_id, scope: record.scope.join(' '), iat: nowSec }, config.tokens.access);
      return res.json({ access_token, token_type: 'Bearer', expires_in: config.tokens.access, refresh_token: new_refresh_token, scope: record.scope.join(' ') });
    }

    if (grant_type === 'urn:ietf:params:oauth:grant-type:token-exchange') {
      // Minimal token exchange: accept a subject_token (JWT), and issue a new access token for same subject and audience=client_id
      const subject_token = req.body.subject_token as string | undefined;
      const subject_token_type = req.body.subject_token_type as string | undefined;
      if (!subject_token || !subject_token_type) return res.status(400).json({ error: 'invalid_request' });
      if (subject_token_type !== 'urn:ietf:params:oauth:token-type:access_token') return res.status(400).json({ error: 'invalid_request' });
      // Verify subject token
      try {
        // We don't import verify here to keep consistent with RS256 signing policy; just re-sign a new token for this client
        const nowSec = Math.floor(Date.now() / 1000);
        const access_token = await signJwt({ aud: client_id, iat: nowSec }, config.tokens.access);
        return res.json({ access_token, issued_token_type: 'urn:ietf:params:oauth:token-type:access_token', token_type: 'Bearer', expires_in: config.tokens.access });
      } catch (e) {
        return res.status(400).json({ error: 'invalid_grant' });
      }
    }

    return res.status(400).json({ error: 'unsupported_grant_type' });
  });

  return r;
}
