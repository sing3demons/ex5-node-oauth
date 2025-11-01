# OAuth2 + OIDC Authorization Server (TypeScript + MongoDB)

Token-only (no cookies/SSO), RSA (RS256) for all JWTs, PKCE, refresh rotation, minimal Token Exchange.

## Prerequisites

- Node.js 20+ (tested with Node 24)
- MongoDB running locally (default: `mongodb://localhost:27017/ex5_node_oauth`)

## Setup

1) Install dependencies

```sh
npm i
```

2) Create `.env` from the example and fill values

```sh
cp .env.example .env
```

- Generate RSA keys (prints .env-ready single-line assignments):

```sh
npm run keys:generate
```

Copy the two lines into `.env` replacing the placeholders:
- `RSA_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"`
- `RSA_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n"`

Also set:
- `MONGODB_URI=mongodb://localhost:27017/ex5_node_oauth`
- `ISSUER=http://localhost:3000`

3) Build and run

```sh
npm run build
npm run start
# or during development
npm run dev
```

4) Seed a client (confidential with PKCE)

```sh
npm run seed:client -- \
  --mongo "mongodb://localhost:27017/ex5_node_oauth" \
  --client-id app-web \
  --client-secret secret123 \
  --redirect-uris "http://localhost:5173/callback" \
  --type confidential \
  --require-pkce true
```

## Endpoints

- Health: `GET /healthz`
- OIDC Discovery: `GET /.well-known/openid-configuration`
- JWKS: `GET /.well-known/jwks.json`
- Authorize: `GET /oauth/authorize` (requires `X-Session-Id` and `X-Transaction-Id` headers)
- Token: `POST /oauth/token` (authorization_code, refresh_token, token-exchange)
- Auth: `POST /api/auth/register`, `POST /api/auth/login` (requires correlation headers)

## Correlation headers

- Provide valid UUID v4 headers consistently across authorize → login/register → authorize(retry):
  - `X-Session-Id: <uuid-v4>`
  - `X-Transaction-Id: <uuid-v4>`

If authorize is called before login/register, the server responds with `401 { error: "login_required" }`.

## PKCE

- If `REQUIRE_PKCE=true` or client `require_pkce=true`:
  - Authorize must include `code_challenge` and `code_challenge_method=S256|plain`
  - Token must include `code_verifier`

## Token Exchange (minimal)

`grant_type=urn:ietf:params:oauth:grant-type:token-exchange` with `subject_token_type=urn:ietf:params:oauth:token-type:access_token` accepted; issues a new RS256 access token for the requesting client.

## Notes

- No cookies, no SSO.
- All tokens are RS256 signed via `jose`.
- Refresh token rotation enforced; old refresh tokens are revoked.
- TTL indexes configured for authorization codes, refresh tokens, and ephemeral auth flows.
