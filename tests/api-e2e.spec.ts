import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { createApp } from '../src/app.js';
import { connectDb, getDb } from '../src/utils/db.js';
import { base64urlRandom, uuidv4 } from '../src/utils/ids.js';
import { config } from '../src/config/env.js';

function sha256Base64url(input: string): string {
  const hash = crypto.createHash('sha256').update(input).digest('base64');
  return hash.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function seedApiClient() {
  const db = getDb();
  const secret = 'api-secret';
  const client = {
    client_id: 'api-client',
    client_secret_hash: await bcrypt.hash(secret, config.security.bcryptRounds),
    client_name: 'API Test Client',
    client_type: 'confidential' as const,
    redirect_uris: [],
    allowed_scopes: ['openid', 'profile', 'email', 'offline_access'],
    default_scopes: ['openid'],
    require_pkce: true,
    require_consent: false,
    auth_method: 'api' as const,
    status: 'active' as const
  };
  await db.collection('clients').deleteMany({ client_id: client.client_id });
  await db.collection('clients').insertOne(client);
  return { id: client.client_id, secret };
}

let app: any;

beforeAll(async () => {
  await connectDb();
  app = await createApp();
});

describe('OIDC Discovery & JWKS', () => {
  it('returns discovery document', async () => {
    const res = await request(app).get('/.well-known/openid-configuration');
    expect(res.status).toBe(200);
    expect(res.body.issuer).toBe(config.oidc.issuer);
    expect(res.body.jwks_uri).toContain('/.well-known/jwks.json');
  });
  it('returns JWKS', async () => {
    const res = await request(app).get('/.well-known/jwks.json');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.keys)).toBe(true);
    expect(res.body.keys.length).toBeGreaterThan(0);
  });
});

describe('Authorization Code + PKCE API flow', () => {
  it('authorizes, issues code, exchanges for tokens, refreshes, userinfo, token-exchange', async () => {
    const { id: clientId, secret } = await seedApiClient();

    // PKCE
    const verifier = base64urlRandom(64);
    const challenge = sha256Base64url(verifier);

    // Correlation
    const sid = uuidv4();
    const tid = uuidv4();

    // 1) authorize (unauthenticated)
    const a1 = await request(app)
      .get('/oauth/authorize')
      .query({
        response_type: 'code',
        client_id: clientId,
        scope: 'openid profile email offline_access',
        code_challenge: challenge,
        code_challenge_method: 'S256'
      })
      .set('x-session-id', sid)
      .set('x-transaction-id', tid);

    expect(a1.status).toBe(401);
    expect(a1.body.error).toBe('login_required');

    // 2) register
    const username = `alice_${base64urlRandom(6)}`;
    const email = `${username}@example.com`;
    const r1 = await request(app)
      .post('/api/auth/register')
      .set('x-session-id', sid)
      .set('x-transaction-id', tid)
      .send({ username, email, password: 'P@ssw0rd!' });
    expect(r1.status).toBe(201);

    // 3) authorize again -> code
    const a2 = await request(app)
      .get('/oauth/authorize')
      .query({
        response_type: 'code',
        client_id: clientId,
        scope: 'openid profile email offline_access',
        code_challenge: challenge,
        code_challenge_method: 'S256'
      })
      .set('x-session-id', sid)
      .set('x-transaction-id', tid);

    expect(a2.status).toBe(200);
    expect(a2.body.code).toBeTruthy();
    const code = a2.body.code as string;

    // 4) token exchange (authorization_code)
    const t1 = await request(app)
      .post('/oauth/token')
      .auth(clientId, secret)
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier
      });
    expect(t1.status).toBe(200);
    expect(t1.body.access_token).toBeTruthy();
    expect(t1.body.refresh_token).toBeTruthy();
    expect(t1.body.id_token).toBeTruthy();

    const accessToken = t1.body.access_token as string;
    const refreshToken = t1.body.refresh_token as string;

    // 5) userinfo
    const u1 = await request(app).get('/userinfo').set('authorization', `Bearer ${accessToken}`);
    expect(u1.status).toBe(200);
    expect(u1.body.sub).toBeTruthy();

    // 6) refresh rotation
    const t2 = await request(app)
      .post('/oauth/token')
      .auth(clientId, secret)
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: refreshToken });
    expect(t2.status).toBe(200);
    expect(t2.body.refresh_token).toBeTruthy();
    expect(t2.body.access_token).toBeTruthy();

    // 7) token-exchange (JWS subject)
    const x1 = await request(app)
      .post('/oauth/token')
      .auth(clientId, secret)
      .type('form')
      .send({
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        subject_token: accessToken,
        subject_token_type: 'urn:ietf:params:oauth:token-type:access_token'
      });
    expect(x1.status).toBe(200);
    expect(typeof x1.body.access_token).toBe('string');

    // 8) token-exchange with JWE issuance
    const x2 = await request(app)
      .post('/oauth/token')
      .auth(clientId, secret)
      .type('form')
      .send({
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        subject_token: accessToken,
        subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        is_encrypted_jwe: 'true'
      });
    expect(x2.status).toBe(200);
    expect((x2.body.access_token as string).split('.').length).toBe(5);
  });
});
