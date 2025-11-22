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

**Option A: API-only mode** (JSON responses, requires correlation headers)

```sh
npm run seed:client -- \
  --mongo "mongodb://localhost:27017/ex5_node_oauth" \
  --client-id app-web \
  --client-secret secret123 \
  --redirect-uris "http://localhost:5173/callback" \
  --type confidential \
  --require-pkce true \
  --auth-method api
```

**Option B: Inline HTML mode** (username-first flow: username → login/register form)

```sh
npm run seed:client -- \
  --mongo "mongodb://localhost:27017/ex5_node_oauth" \
  --client-id html-client \
  --client-secret html-secret \
  --redirect-uris "http://localhost:5173/callback" \
  --type confidential \
  --require-pkce true \
  --auth-method html
```

**Option C: External redirect mode** (redirect to external login page)

```sh
npm run seed:client -- \
  --mongo "mongodb://localhost:27017/ex5_node_oauth" \
  --client-id demo-client \
  --client-secret demo-secret \
  --redirect-uris "http://localhost:5173/callback" \
  --type confidential \
  --require-pkce true \
  --auth-method redirect \
  --external-login-url "http://localhost:5174/login"
```

## Endpoints

- Health: `GET /healthz`
- OIDC Discovery: `GET /.well-known/openid-configuration`
- JWKS: `GET /.well-known/jwks.json`
- UserInfo: `GET /userinfo` (or `POST /userinfo`) — Bearer access_token (JWS or JWE)
- Authorize: `GET /oauth/authorize` (behavior depends on client `auth_method`)
- Token: `POST /oauth/token` (authorization_code, refresh_token, token-exchange)
- Auth: `POST /api/auth/register`, `POST /api/auth/login` (API mode only; requires correlation headers)
- Continue (external redirect): `POST /oauth/authorize/continue` (for redirect mode)

## Client Authentication Methods

The server supports three `auth_method` modes per client:

### 1. **API mode** (`auth_method=api`)

**Flow:**
- Client app manages its own UI
- User logs in via `POST /api/auth/login` with correlation headers (`X-Session-Id`, `X-Transaction-Id`)
- Then calls `GET /oauth/authorize` with same correlation headers to get authorization code
- Exchange code for tokens at `POST /oauth/token`

**Requirements:**
- Correlation headers must be valid UUID v4 and consistent across all requests
- Authorization fails if user not authenticated

### 2. **Inline HTML mode** (`auth_method=html`)

**Flow:**
- User visits `GET /oauth/authorize?response_type=code&client_id=...&redirect_uri=...&scope=...&state=...&code_challenge=...&response_mode=...`
- Server renders a **username-first form** inline:
  - Step 1: Enter username
  - Step 2a: If username exists → show login form (password only)
  - Step 2b: If username doesn't exist → show register form (email + password + confirm)
- After successful login/register, server issues code and responds based on `response_mode`:
  - `query` (default): redirect to `redirect_uri?code=...&state=...`
  - `fragment`: redirect to `redirect_uri#code=...&state=...`
  - `form_post`: auto-submit HTML form posting code to redirect_uri

**No correlation headers needed** — the server generates and carries them in hidden form fields.

### 3. **External redirect mode** (`auth_method=redirect`)

**Flow:**
- User visits `GET /oauth/authorize?response_type=code&client_id=...&redirect_uri=...&scope=...&state=...&code_challenge=...&response_mode=...`
- Server generates correlation IDs and **302 redirects** to `client.external_login_url` with:
  - `continue`: callback URL to `POST /oauth/authorize/continue`
  - All original authorize params (response_type, client_id, redirect_uri, scope, state, code_challenge, code_challenge_method, nonce, response_mode)
  - Correlation IDs (x_session_id, x_transaction_id)
- External login page collects credentials and **POSTs** to the `continue` URL with:
  - `action=login` (username, password) or `action=register` (username, email, password, password_confirm)
  - All received parameters (correlation + authorize params)
- Server authenticates, issues code, and responds based on `response_mode`:
  - `query` (default): redirect to `redirect_uri?code=...&state=...`
  - `fragment`: redirect to `redirect_uri#code=...&state=...`
  - `form_post`: auto-submit HTML form posting code to redirect_uri

**Test page provided:** `test-external-login.html` (open in browser on port 5174 for testing)

## Correlation headers (API mode only)

- Provide valid UUID v4 headers consistently across authorize → login/register → authorize(retry):
  - `X-Session-Id: <uuid-v4>`
  - `X-Transaction-Id: <uuid-v4>`

If authorize is called before login/register, the server responds with `401 { error: "login_required" }`.

## PKCE

- If `REQUIRE_PKCE=true` or client `require_pkce=true`:
  - Authorize must include `code_challenge` and `code_challenge_method=S256|plain`
  - Token must include `code_verifier`

## Response Mode (OIDC standard + extension)

The server supports the following `response_mode` values:

**OIDC Standard:**
- **`query`** (default): Authorization code returned in query string (`?code=...`)
- **`fragment`**: Authorization code returned in URL fragment (`#code=...`)
- **`form_post`**: Authorization code posted via auto-submitting HTML form

**Non-standard extension (for internal/API clients only):**
- **`json`**: Authorization code returned as JSON response `{ "code": "...", "state": "...", "redirect_uri": "..." }`
  - ⚠️ Not included in OIDC discovery `response_modes_supported`
  - Use only for controlled first-party API clients
  - Standard OIDC clients will not recognize this mode

Example: `GET /oauth/authorize?...&response_mode=json`

## Token Exchange (minimal)

`grant_type=urn:ietf:params:oauth:grant-type:token-exchange` with `subject_token_type=urn:ietf:params:oauth:token-type:access_token` accepted; issues a new RS256 access token for the requesting client.

### JWS/JWE support and flags

The Token Exchange endpoint accepts both JWS (RS256 signed) and JWE (RSA-OAEP + A256GCM) as `subject_token`.

Behavior can be controlled by environment flags and an optional per-request override:

- `TOKEN_EXCHANGE_REQUIRE_SUBJECT_JWE` (boolean, default: false)
  - If `true`, the server REQUIRES the incoming `subject_token` to be a JWE (5-part token). JWS subject tokens will be rejected.
- `TOKEN_EXCHANGE_ISSUE_JWE_ACCESS` (boolean, default: false)
  - If `true`, the server will issue the new access_token as JWE by default.
- Per-request override: `is_encrypted_jwe=true|1|yes`
  - When provided in the token exchange request body, forces the issued access_token to be JWE for that call, regardless of the default.

Example (JWS subject token, request JWE response):

```sh
curl -X POST "$ISSUER/oauth/token" \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=urn:ietf:params:oauth:grant-type:token-exchange" \
  -d "subject_token=$SUBJECT_ACCESS_TOKEN" \
  -d "subject_token_type=urn:ietf:params:oauth:token-type:access_token" \
  -d "is_encrypted_jwe=true"
```

Example (require JWE subject tokens globally):

```
TOKEN_EXCHANGE_REQUIRE_SUBJECT_JWE=true
```

Example (always issue JWE access tokens from token-exchange):

```
TOKEN_EXCHANGE_ISSUE_JWE_ACCESS=true
```

Notes:
- The server auto-detects token format by part count: JWS=3 parts, JWE=5 parts.
- `actor_token` (optional) is supported as JWS or JWE; the issued token will include `act: { sub }` when present.

## Notes

- No cookies, no SSO.
- All tokens are RS256 signed via `jose`.
- Refresh token rotation enforced; old refresh tokens are revoked.
- TTL indexes configured for authorization codes, refresh tokens, and ephemeral auth flows.
- UserInfo returns claims filtered by scopes in the access_token:
  - `openid`: returns only `sub`
  - `profile`: adds `preferred_username`, `updated_at`
  - `email`: adds `email`, `email_verified`
# ex5-node-oauth
