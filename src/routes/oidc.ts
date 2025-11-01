import { Router, Request, Response } from 'express';
import { config } from '../config/env.js';
import { getJwks } from '../utils/jwt.js';

export function oidcRouter() {
  const r = Router();

  r.get('/.well-known/openid-configuration', (_req: Request, res: Response) => {
    const issuer = config.oidc.issuer;
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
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

  return r;
}
