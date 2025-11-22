import { Router, Request, Response } from 'express';
import { getDb } from '../utils/db.js';
import { AuthenticationSessionRepo } from '../repositories/authenticationSessionRepo.js';
import { ClientsRepo } from '../repositories/clientsRepo.js';
import { CodeRepo } from '../repositories/codeRepo.js';
import { UsersRepo } from '../repositories/usersRepo.js';
import { base64urlRandom, nowPlusSeconds, uuidv4 } from '../utils/ids.js';
import { config } from '../config/env.js';
import { signJwt, verifyJwt, decryptJwe, encryptJwe } from '../utils/jwt.js';
import { shouldIssueIdToken, shouldIssueRefreshToken, buildIdTokenPayload } from '../utils/oidc.js';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { RefreshTokenRepo } from '../repositories/refreshTokenRepo.js';
import { ObjectId } from 'mongodb';
import { LogAction } from '../utils/structuredLogger.js';
import z from 'zod';
import { validate } from '../utils/validate.js';

function sha256Base64url(input: string): string {
    const hash = crypto.createHash('sha256').update(input).digest('base64');
    return hash.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function hashToken(input: string): string {
    return crypto.createHash('sha256').update(input).digest('hex');
}

function htmlPage(title: string, body: string) {
    return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${title}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .container {
      background: white;
      border-radius: 16px;
      box-shadow: 0 20px 60px rgba(0,0,0,0.3);
      padding: 48px 40px;
      width: 100%;
      max-width: 440px;
    }
    h1 {
      font-size: 28px;
      font-weight: 600;
      color: #1a202c;
      margin-bottom: 8px;
      text-align: center;
    }
    p {
      color: #718096;
      font-size: 15px;
      text-align: center;
      margin-bottom: 32px;
    }
    label {
      display: block;
      font-size: 14px;
      font-weight: 500;
      color: #4a5568;
      margin-bottom: 8px;
      margin-top: 20px;
    }
    input[type="text"],
    input[type="password"] {
      width: 100%;
      padding: 12px 16px;
      font-size: 15px;
      border: 2px solid #e2e8f0;
      border-radius: 8px;
      transition: all 0.2s;
      font-family: inherit;
    }
    input[type="text"]:focus,
    input[type="password"]:focus {
      outline: none;
      border-color: #667eea;
      box-shadow: 0 0 0 3px rgba(102,126,234,0.1);
    }
    button {
      width: 100%;
      padding: 14px 24px;
      margin-top: 32px;
      font-size: 16px;
      font-weight: 600;
      color: white;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      border: none;
      border-radius: 8px;
      cursor: pointer;
      transition: transform 0.2s, box-shadow 0.2s;
      font-family: inherit;
    }
    button:hover {
      transform: translateY(-2px);
      box-shadow: 0 10px 25px rgba(102,126,234,0.4);
    }
    button:active {
      transform: translateY(0);
    }
    .error {
      background: #fed7d7;
      color: #c53030;
      padding: 12px 16px;
      border-radius: 8px;
      font-size: 14px;
      margin-bottom: 24px;
      text-align: center;
    }
    @media (max-width: 480px) {
      .container { padding: 32px 24px; }
      h1 { font-size: 24px; }
    }
  </style>
</head>
<body>
  <div class="container">
    ${body}
  </div>
</body>
</html>`;
}


const schemaQueryParamsAuthorize = z.object({
    response_type: z.string(),
    client_id: z.string(),
    redirect_uri: z.string().optional(),
    scope: z.string().min(2).max(100).optional(),
    state: z.string().optional(),
    code_challenge: z.string().optional(),
    code_challenge_method: z.enum(['plain', 'S256']).optional(),
    nonce: z.string().optional(),
    response_mode: z.enum(['query', 'fragment']).optional()
})

export function oauthRouter() {
    const r = Router();

    // Authorization endpoint
    r.get('/oauth/authorize', async (req: Request, res: Response) => {
        const sessionId = req.header('x-session-id') || req.query.x_session_id as string;
        const transactionId = req.header('x-transaction-id') || req.query.x_transaction_id as string;
        const sid = uuidv4();
        const tid = uuidv4();
        const logger = req.logger.setContext({
            sessionId: sessionId || sid,
            transactionId: transactionId || tid
        })
        logger.info(LogAction.INBOUND(`${req.method} ${req.url} received`), {
            headers: req.headers,
            query: req.query,
            method: req.method,
            url: req.url
        })
        const db = getDb();
        const flows = new AuthenticationSessionRepo(db, logger);
        const clients = new ClientsRepo(db);
        const result = validate(schemaQueryParamsAuthorize, req.query);

        if (!result.success) {
            res.status(400).json({ error: 'invalid_request' });
            logger.info(LogAction.OUTBOUND(`${req.method} ${req.url} validation failed`), {
                status: res.statusCode,
                headers: res.getHeaders(),
                body: {
                    error: 'invalid_request',
                    details: result.desc
                }
            });
            return
        }

        const {
            response_type,
            client_id,
            redirect_uri,
            scope: scopeStr,
            state,
            code_challenge,
            code_challenge_method,
            nonce,
            response_mode,
        } = result.data;


        if (response_type !== 'code') {
            res.status(400).json({ error: 'unsupported_response_type' });
            logger.info(LogAction.OUTBOUND(`${req.method} ${req.url}`), {
                status: res.statusCode,
                headers: res.getHeaders(),
                body: {
                    error: 'unsupported_response_type',
                }
            });
            return
        }


        // Log the successful validation
        logger.debug(LogAction.DB_REQUEST("->", "read"), `db.clients.findOne({ client_id: ${client_id}, status: 'active' })`)
        const client = await clients.findActiveById(client_id);
        logger.debug(LogAction.DB_REQUEST("<-", "read"), {
            result: client || null
        })

        if (!client) {
            res.status(400).json({ error: 'invalid_client' });
            logger.info(LogAction.OUTBOUND(`${req.method} ${req.url}`), {
                status: res.statusCode,
                headers: res.getHeaders(),
                body: {
                    error: 'invalid_client',
                }
            });
            return
        }

        // Determine client auth method once for this request
        const authMethod = client.auth_method || 'api';

        // Validate redirect_uri
        // - โหมด api และ html: อนุญาตให้ไม่ส่ง redirect_uri ได้ (จะตอบเป็น JSON)
        // - โหมด redirect: ต้องส่ง redirect_uri และต้องอยู่ในรายการที่ลงทะเบียน
        if (!redirect_uri) {
            if (authMethod === 'redirect') {
                res.status(400).json({ error: 'invalid_request', error_description: 'redirect_uri required for redirect auth_method' });
                logger.info(LogAction.OUTBOUND(`${req.method} ${req.url}`), {
                    status: res.statusCode,
                    headers: res.getHeaders(),
                    body: {
                        error: 'invalid_request',
                        error_description: 'redirect_uri required for redirect auth_method'
                    }
                });
                return
            }
        } else if (!client.redirect_uris.includes(redirect_uri)) {
            res.status(400).json({ error: 'invalid_request', error_description: 'redirect_uri not registered' });
            logger.info(LogAction.OUTBOUND(`${req.method} ${req.url}`), {
                status: res.statusCode,
                headers: res.getHeaders(),
                body: {
                    error: 'invalid_request',
                    error_description: 'redirect_uri not registered'
                }
            });
            return
        }

        // Scope
        const scope = (scopeStr || '').split(' ').filter(Boolean);
        const unsupported = scope.filter(s => !config.oidc.supportedScopes.includes(s));
        if (unsupported.length) {
            res.status(400).json({ error: 'invalid_scope' });
            logger.info(LogAction.OUTBOUND(`${req.method} ${req.url}`), {
                status: res.statusCode,
                headers: res.getHeaders(),
                body: {
                    error: 'invalid_scope',
                }
            });
            return
        }

        // PKCE requirements
        const requirePkce = config.oidc.requirePkce || client.require_pkce;
        if (requirePkce && !code_challenge) {
            res.status(400).json({ error: 'invalid_request', error_description: 'PKCE code_challenge required' });
            logger.info(LogAction.OUTBOUND(`${req.method} ${req.url}`), {
                status: res.statusCode,
                headers: res.getHeaders(),
                body: {
                    error: 'invalid_request',
                    error_description: 'PKCE code_challenge required'
                }
            });
            return
        }



        if (!sessionId || !transactionId) {
            // Check client auth_method to decide response type

            if (authMethod === 'api') {
                // API-only: require headers/query params
                res.status(400).json({ error: 'invalid_request', error_description: 'Missing correlation identifiers' });
                logger.info(LogAction.OUTBOUND(`${req.method} ${req.url}`), {
                    status: res.statusCode,
                    headers: res.getHeaders(),
                    body: {
                        error: 'invalid_request',
                        error_description: 'Missing correlation identifiers'
                    }
                });
                return
            }

            // HTML or redirect: bootstrap a new flow

            await flows.upsertPending({
                session_id: sid,
                transaction_id: tid,
                client_id,
                redirect_uri,
                scope,
                code_challenge,
                code_challenge_method: (code_challenge_method as any) ?? 'S256',
                nonce,
                user_id: undefined,
                expires_at: nowPlusSeconds(config.tokens.session)
            } as any);

            if (authMethod === 'html') {
                // Step 1: ask for username first
                const form = `
          <h1>ระบุชื่อผู้ใช้</h1>
          <p>กรอกชื่อผู้ใช้เพื่อตรวจสอบว่ามีบัญชีอยู่แล้วหรือไม่</p>
          <form method="post" action="/oauth/authorize">
            <input type="hidden" name="step" value="username">
            <input type="hidden" name="response_type" value="${response_type}">
            <input type="hidden" name="response_mode" value="${response_mode || ''}">
            <input type="hidden" name="client_id" value="${client_id}">
            <input type="hidden" name="redirect_uri" value="${redirect_uri || ''}">
            <input type="hidden" name="scope" value="${scopeStr || ''}">
            <input type="hidden" name="state" value="${state || ''}">
            <input type="hidden" name="code_challenge" value="${code_challenge || ''}">
            <input type="hidden" name="code_challenge_method" value="${code_challenge_method || ''}">
            <input type="hidden" name="nonce" value="${nonce || ''}">
            <input type="hidden" name="x_session_id" value="${sid}">
            <input type="hidden" name="x_transaction_id" value="${tid}">
            <label>ชื่อผู้ใช้</label>
            <input type="text" name="username" autocomplete="username" required autofocus>
            <button type="submit">ถัดไป</button>
          </form>`;
                return res.send(htmlPage('ตรวจสอบผู้ใช้', form));
            }

            // authMethod === 'redirect': redirect to external login page
            const externalUrl = client.external_login_url;
            if (!externalUrl) {
                return res.status(400).json({ error: 'invalid_request', error_description: 'external_login_url not configured for client' });
            }
            const continueUrl = `${config.oidc.issuer.replace(/\/+$/, '')}/oauth/authorize/continue`;
            const url = new URL(externalUrl);
            url.searchParams.set('continue', continueUrl);
            url.searchParams.set('response_type', response_type);
            url.searchParams.set('client_id', client_id);
            if (redirect_uri) url.searchParams.set('redirect_uri', redirect_uri);

            if (scopeStr) url.searchParams.set('scope', scopeStr);
            if (response_mode) url.searchParams.set('response_mode', response_mode);
            if (state) url.searchParams.set('state', state);
            if (code_challenge) url.searchParams.set('code_challenge', code_challenge);
            if (code_challenge_method) url.searchParams.set('code_challenge_method', code_challenge_method);
            if (nonce) url.searchParams.set('nonce', nonce);
            url.searchParams.set('x_session_id', sid);
            url.searchParams.set('x_transaction_id', tid);
            return res.redirect(302, url.toString());
        }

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
            expires_at: nowPlusSeconds(config.tokens.session)
        } as any);

        // Check flow
        const flow = await flows.requireForHeaders(sessionId, transactionId);
        if (!flow.authenticated || !flow.user_id) {
            // Check client auth_method to decide response type

            if (authMethod === 'html') {
                // Step 1 on revisit: still show username prompt
                const form = `
          <h1>ระบุชื่อผู้ใช้</h1>
          <p>กรอกชื่อผู้ใช้เพื่อตรวจสอบว่ามีบัญชีอยู่แล้วหรือไม่</p>
          <form method="post" action="/oauth/authorize">
            <input type="hidden" name="step" value="username">
            <input type="hidden" name="response_type" value="${response_type}">
            <input type="hidden" name="response_mode" value="${response_mode || ''}">
            <input type="hidden" name="client_id" value="${client_id}">
            <input type="hidden" name="redirect_uri" value="${redirect_uri || ''}">
            <input type="hidden" name="scope" value="${scopeStr || ''}">
            <input type="hidden" name="state" value="${state || ''}">
            <input type="hidden" name="code_challenge" value="${code_challenge || ''}">
            <input type="hidden" name="code_challenge_method" value="${code_challenge_method || ''}">
            <input type="hidden" name="nonce" value="${nonce || ''}">
            <input type="hidden" name="x_session_id" value="${sessionId}">
            <input type="hidden" name="x_transaction_id" value="${transactionId}">
            <label>ชื่อผู้ใช้</label>
            <input type="text" name="username" autocomplete="username" required autofocus>
            <button type="submit">ถัดไป</button>
          </form>`;
                return res.send(htmlPage('ตรวจสอบผู้ใช้', form));
            }

            // API mode: return JSON error
            return res.status(401).json({ error: 'login_required', error_description: 'User must login via /api/auth/login or register' });
        }

        // Issue code
        const codes = new CodeRepo(db);
        const code = base64urlRandom(32);
        const authCode = await codes.create({
            code,
            client_id,
            user_id: flow.user_id as ObjectId,
            redirect_uri: redirect_uri || "",
            scope,
            code_challenge: requirePkce ? code_challenge : undefined,
            code_challenge_method: requirePkce ? (code_challenge_method as any) || 'S256' : undefined,
            nonce,
            expires_at: nowPlusSeconds(config.tokens.authCode)
        });

        await flows.completeWithCode(sessionId, transactionId);

        // Handle response_mode per OIDC spec: query (default), fragment, form_post
        const mode = response_mode || 'query';

        // If no redirect_uri (API mode), always return JSON code
        if (!redirect_uri) {
            return res.json({ code: authCode.code, state: state || undefined, redirect_uri });
        }


        const params = new URLSearchParams();
        params.set('code', authCode.code);
        if (state) params.set('state', state);

        if (mode === 'fragment') {
            const url = new URL(redirect_uri);
            url.hash = params.toString();
            return res.redirect(url.toString());
        }

//         if (mode === 'form_post') {
//             const formHtml = `<!doctype html>
// <html>
// <head><title>Submit</title></head>
// <body onload="document.forms[0].submit()">
//   <form method="post" action="${redirect_uri}">
//     <input type="hidden" name="code" value="${authCode.code}">
//     ${state ? `<input type="hidden" name="state" value="${state}">` : ''}
//     <noscript><button type="submit">Continue</button></noscript>
//   </form>
// </body>
// </html>`;
//             return res.send(formHtml);
//         }

        // Default: query mode
        const url = new URL(redirect_uri);
        url.searchParams.set('code', authCode.code);
        if (state) url.searchParams.set('state', state);
        res.redirect(url.toString());
    });

    // POST /oauth/authorize: multi-step inline login/register
    r.post('/oauth/authorize', async (req: Request, res: Response) => {
        const db = getDb();
        const flows = new AuthenticationSessionRepo(db, req.logger);
        const users = new UsersRepo(db);
        const clients = new ClientsRepo(db);

        const {
            client_id,
            redirect_uri,
            scope: scopeStr,
            state,
            code_challenge,
            code_challenge_method,
            nonce,
            response_mode,
            x_session_id,
            x_transaction_id,
            username,
            password,
            password_confirm,
            email,
            step
        } = req.body as Record<string, string>;

        const sessionId = x_session_id;
        const transactionId = x_transaction_id;

        if (!sessionId || !transactionId) {
            return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">ข้อมูล session หายไป กรุณาลองใหม่อีกครั้ง</div>'));
        }

        // Authenticate user
        await flows.requireForHeaders(sessionId, transactionId);
        const client = await clients.findActiveById(client_id);
        if (!client) return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">Client ไม่ถูกต้อง</div>'));
        const authMethod = client.auth_method || 'api';
        if (!redirect_uri) {
            if (authMethod === 'redirect') {
                return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">ต้องระบุ redirect_uri สำหรับ client นี้</div>'));
            }
        } else if (!client.redirect_uris.includes(redirect_uri)) {
            return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">redirect_uri ไม่ถูกต้อง</div>'));
        }

        // Step handling
        const currentStep = step || (password ? 'login' : 'username');

        if (currentStep === 'username') {
            if (!username) {
                return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">กรุณากรอกชื่อผู้ใช้</div>'));
            }
            const existing = await users.findByUsername(username);
            if (existing) {
                // render login form
                const form = `
          <h1>เข้าสู่ระบบ</h1>
          <p>ผู้ใช้ <strong>${username}</strong> พบในระบบ โปรดกรอกรหัสผ่าน</p>
          <form method="post" action="/oauth/authorize">
            <input type="hidden" name="step" value="login">
            <input type="hidden" name="response_type" value="code">
            <input type="hidden" name="response_mode" value="${response_mode || ''}">
            <input type="hidden" name="client_id" value="${client_id}">
            <input type="hidden" name="redirect_uri" value="${redirect_uri || ''}">
            <input type="hidden" name="scope" value="${scopeStr || ''}">
            <input type="hidden" name="state" value="${state || ''}">
            <input type="hidden" name="code_challenge" value="${code_challenge || ''}">
            <input type="hidden" name="code_challenge_method" value="${code_challenge_method || ''}">
            <input type="hidden" name="nonce" value="${nonce || ''}">
            <input type="hidden" name="x_session_id" value="${sessionId}">
            <input type="hidden" name="x_transaction_id" value="${transactionId}">
            <input type="hidden" name="username" value="${username}">
            <label>รหัสผ่าน</label>
            <input type="password" name="password" autocomplete="current-password" required autofocus>
            <button type="submit">เข้าสู่ระบบ</button>
          </form>`;
                return res.send(htmlPage('เข้าสู่ระบบ', form));
            } else {
                // render register form
                const form = `
          <h1>สร้างบัญชีใหม่</h1>
          <p>ไม่พบผู้ใช้ <strong>${username}</strong> โปรดสร้างบัญชีใหม่</p>
          <form method="post" action="/oauth/authorize">
            <input type="hidden" name="step" value="register">
            <input type="hidden" name="response_type" value="code">
            <input type="hidden" name="response_mode" value="${response_mode || ''}">
            <input type="hidden" name="client_id" value="${client_id}">
            <input type="hidden" name="redirect_uri" value="${redirect_uri || ''}">
            <input type="hidden" name="scope" value="${scopeStr || ''}">
            <input type="hidden" name="state" value="${state || ''}">
            <input type="hidden" name="code_challenge" value="${code_challenge || ''}">
            <input type="hidden" name="code_challenge_method" value="${code_challenge_method || ''}">
            <input type="hidden" name="nonce" value="${nonce || ''}">
            <input type="hidden" name="x_session_id" value="${sessionId}">
            <input type="hidden" name="x_transaction_id" value="${transactionId}">
            <input type="hidden" name="username" value="${username}">
            <label>อีเมล</label>
            <input type="text" name="email" autocomplete="email" required>
            <label>รหัสผ่าน</label>
            <input type="password" name="password" autocomplete="new-password" required>
            <label>ยืนยันรหัสผ่าน</label>
            <input type="password" name="password_confirm" autocomplete="new-password" required>
            <button type="submit">สมัครสมาชิก</button>
          </form>`;
                return res.send(htmlPage('สมัครสมาชิก', form));
            }
        }

        if (currentStep === 'register') {
            if (!username || !email || !password || !password_confirm) {
                return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">กรุณากรอกข้อมูลให้ครบถ้วน</div>'));
            }
            if (password !== password_confirm) {
                return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">รหัสผ่านไม่ตรงกัน</div>'));
            }
            const existing = await users.findByUsername(username);
            if (existing) {
                return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">ชื่อนี้ถูกใช้แล้ว</div>'));
            }
            const hash = await bcrypt.hash(password, 12);
            const created = await users.create({ username, email, password_hash: hash });

            // Check flow state before marking authenticated
            const flow = await flows.requireForHeaders(sessionId, transactionId);
            if (flow.status === 'completed') {
                return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">Flow นี้ถูกใช้ไปแล้ว กรุณาเริ่มใหม่</div>'));
            }
            if (!flow.authenticated) {
                await flows.markAuthenticated(sessionId, transactionId, created._id!);
            }
            // proceed to code issue below
        }

        if (currentStep === 'login') {
            if (!username || !password) {
                return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">กรุณากรอกชื่อผู้ใช้และรหัสผ่าน</div>'));
            }
            const user = await users.findByUsername(username);
            if (!user) {
                return res.status(401).send(htmlPage('ล็อกอินล้มเหลว', '<div class="error">ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง</div>'));
            }
            const ok = await bcrypt.compare(password, user.password_hash);
            if (!ok) {
                return res.status(401).send(htmlPage('ล็อกอินล้มเหลว', '<div class="error">ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง</div>'));
            }

            // Check flow state before marking authenticated
            const flow = await flows.requireForHeaders(sessionId, transactionId);
            if (flow.status === 'completed') {
                return res.status(400).send(htmlPage('ข้อผิดพลาด', '<div class="error">Flow นี้ถูกใช้ไปแล้ว กรุณาเริ่มใหม่</div>'));
            }
            if (!flow.authenticated) {
                await flows.markAuthenticated(sessionId, transactionId, user._id!);
            }
        }

        // Now issue code (same logic as GET after authenticated)
        const scope = (scopeStr || '').split(' ').filter(Boolean);
        const codes = new CodeRepo(db);
        const code = base64urlRandom(32);
        const authCode = await codes.create({
            code,
            client_id,
            user_id: (await flows.requireForHeaders(sessionId, transactionId)).user_id!,
            redirect_uri,
            scope,
            code_challenge: code_challenge || undefined,
            code_challenge_method: (code_challenge_method as any) || undefined,
            nonce: nonce || undefined,
            expires_at: nowPlusSeconds(config.tokens.authCode)
        });

        await flows.completeWithCode(sessionId, transactionId);

        // Handle response_mode per OIDC spec: query (default), fragment, form_post
        const mode = response_mode || 'query';

        // If no redirect_uri (API mode), always return JSON code
        if (!redirect_uri) {
            return res.json({ code: authCode.code, state: state || undefined, redirect_uri });
        }


        const params = new URLSearchParams();
        params.set('code', authCode.code);
        if (state) params.set('state', state);

        if (mode === 'fragment') {
            const url = new URL(redirect_uri);
            url.hash = params.toString();
            return res.redirect(url.toString());
        }

        if (mode === 'form_post') {
            const formHtml = `<!doctype html>
<html>
<head><title>Submit</title></head>
<body onload="document.forms[0].submit()">
  <form method="post" action="${redirect_uri}">
    <input type="hidden" name="code" value="${authCode.code}">
    ${state ? `<input type="hidden" name="state" value="${state}">` : ''}
    <noscript><button type="submit">Continue</button></noscript>
  </form>
</body>
</html>`;
            return res.send(formHtml);
        }

        // Default: query mode
        const url = new URL(redirect_uri);
        url.searchParams.set('code', authCode.code);
        if (state) url.searchParams.set('state', state);
        res.redirect(url.toString());
    });

    // POST /oauth/authorize/continue: external login UI posts back here
    r.post('/oauth/authorize/continue', async (req: Request, res: Response) => {
        const db = getDb();
        const flows = new AuthenticationSessionRepo(db, req.logger);
        const users = new UsersRepo(db);
        const clients = new ClientsRepo(db);

        const {
            response_type,
            client_id,
            redirect_uri,
            scope: scopeStr,
            state,
            code_challenge,
            code_challenge_method,
            nonce,
            response_mode,
            x_session_id,
            x_transaction_id,
            username,
            password,
            password_confirm,
            email,
            action
        } = req.body as Record<string, string>;

        if (response_type !== 'code') {
            return res.status(400).json({ error: 'unsupported_response_type' });
        }
        const client = await clients.findActiveById(client_id);
        if (!client) return res.status(400).json({ error: 'invalid_client' });
        if (!client.redirect_uris.includes(redirect_uri)) {
            return res.status(400).json({ error: 'invalid_request', error_description: 'redirect_uri not registered' });
        }

        if (!x_session_id || !x_transaction_id) {
            return res.status(400).json({ error: 'invalid_request', error_description: 'missing correlation' });
        }
        const flow = await flows.requireForHeaders(x_session_id, x_transaction_id);

        // Check if flow already completed
        if (flow.status === 'completed') {
            return res.status(400).json({ error: 'invalid_request', error_description: 'flow already completed' });
        }

        if (action === 'register') {
            if (!username || !email || !password || !password_confirm) {
                return res.status(400).json({ error: 'invalid_request' });
            }
            if (password !== password_confirm) {
                return res.status(400).json({ error: 'invalid_request' });
            }
            const existing = await users.findByUsername(username);
            if (existing) return res.status(400).json({ error: 'invalid_request' });
            const hash = await bcrypt.hash(password, 12);
            const created = await users.create({ username, email, password_hash: hash });
            if (!flow.authenticated) {
                await flows.markAuthenticated(x_session_id, x_transaction_id, created._id!);
            }
        } else if (action === 'login') {
            if (!username || !password) return res.status(400).json({ error: 'invalid_request' });
            const user = await users.findByUsername(username);
            if (!user) return res.status(401).json({ error: 'access_denied' });
            const ok = await bcrypt.compare(password, user.password_hash);
            if (!ok) return res.status(401).json({ error: 'access_denied' });
            if (!flow.authenticated) {
                await flows.markAuthenticated(x_session_id, x_transaction_id, user._id!);
            }
        } else {
            return res.status(400).json({ error: 'invalid_request' });
        }

        // issue code - reuse flow variable from earlier
        const scope = (scopeStr || '').split(' ').filter(Boolean);
        const codes = new CodeRepo(db);
        const code = base64urlRandom(32);
        const updatedFlow = await flows.requireForHeaders(x_session_id, x_transaction_id);
        const authCode = await codes.create({
            code,
            client_id,
            user_id: updatedFlow.user_id!,
            redirect_uri,
            scope,
            code_challenge: code_challenge || undefined,
            code_challenge_method: (code_challenge_method as any) || undefined,
            nonce: nonce || undefined,
            expires_at: nowPlusSeconds(config.tokens.authCode)
        });
        await flows.completeWithCode(x_session_id, x_transaction_id);

        // Handle response_mode per OIDC spec: query (default), fragment, form_post
        const mode = response_mode || 'query';

        // If no redirect_uri (API mode), always return JSON code
        if (!redirect_uri) {
            return res.json({ code: authCode.code, state: state || undefined, redirect_uri });
        }


        const params = new URLSearchParams();
        params.set('code', authCode.code);
        if (state) params.set('state', state);

        if (mode === 'fragment') {
            const url = new URL(redirect_uri);
            url.hash = params.toString();
            return res.redirect(url.toString());
        }

        if (mode === 'form_post') {
            const formHtml = `<!doctype html>
<html>
<head><title>Submit</title></head>
<body onload="document.forms[0].submit()">
  <form method="post" action="${redirect_uri}">
    <input type="hidden" name="code" value="${authCode.code}">
    ${state ? `<input type="hidden" name="state" value="${state}">` : ''}
    <noscript><button type="submit">Continue</button></noscript>
  </form>
</body>
</html>`;
            return res.send(formHtml);
        }

        // Default: query mode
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
        const users = new UsersRepo(db);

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
            // Normalize redirect_uri comparison: treat null/undefined/"" as equivalent (API mode has no redirect_uri)
            const norm = (v?: string | null) => (v && v.length > 0 ? v : undefined);
            if (norm(row.redirect_uri as any) !== norm(redirect_uri)) return res.status(400).json({ error: 'invalid_grant' });
            // PKCE verify
            if (row.code_challenge) {
                if (!code_verifier) return res.status(400).json({ error: 'invalid_grant', error_description: 'code_verifier required' });
                const method = (row.code_challenge_method || 'S256').toString().toUpperCase();
                const computed = method === 'S256' ? sha256Base64url(code_verifier) : code_verifier;
                if (process.env.DEBUG_PKCE === '1' || process.env.DEBUG_PKCE === 'true') {
                    console.debug('[PKCE]', {
                        method,
                        provided_challenge: row.code_challenge,
                        computed_challenge: computed,
                        verifier_len: code_verifier?.length
                    });
                }
                if (computed !== row.code_challenge) return res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE verification failed' });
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

            // Conditionally issue refresh_token only when 'offline_access' is requested
            let refresh_token: string | undefined;
            if (shouldIssueRefreshToken(scope)) {
                const jti = base64urlRandom(16);
                const family = base64urlRandom(16);
                const refresh_payload = { sub: userId.toHexString(), aud: client_id, scope: scope.join(' '), jti, fam: family, iat: nowSec };
                refresh_token = await signJwt(refresh_payload, config.tokens.refresh);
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
            }

            // Conditionally include id_token only when 'openid' is requested
            let id_token: string | undefined;
            if (shouldIssueIdToken(scope)) {
                const userDoc = await users.col().findOne({ _id: userId, status: 'active' } as any);
                const idTokenPayload = buildIdTokenPayload({
                    sub: userId.toHexString(),
                    aud: client_id,
                    nonce: row.nonce,
                    iat: nowSec,
                    scopes: scope,
                    user: userDoc as any
                });
                id_token = await signJwt(idTokenPayload, config.tokens.access);
            }

            const response: any = {
                access_token,
                token_type: 'Bearer',
                expires_in: config.tokens.access,
                scope: scope.join(' ')
            };
            if (refresh_token) response.refresh_token = refresh_token;
            if (id_token) response.id_token = id_token;
            return res.json(response);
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
            // If original scope included 'openid', also return a fresh id_token per OIDC Section 12
            let id_token: string | undefined;
            if (shouldIssueIdToken(record.scope)) {
                // Fetch user to enrich claims according to scopes
                const uId = record.user_id instanceof ObjectId ? record.user_id : new ObjectId(record.user_id);
                const userDoc = await users.col().findOne({ _id: uId, status: 'active' } as any);
                const subStr = (record.user_id as any).toHexString ? (record.user_id as any).toHexString() : uId.toHexString();
                const idTokenPayload = buildIdTokenPayload({
                    sub: subStr,
                    aud: client_id,
                    iat: nowSec,
                    scopes: record.scope,
                    user: userDoc as any
                });
                id_token = await signJwt(idTokenPayload, config.tokens.access);
            }

            const response: any = {
                access_token,
                token_type: 'Bearer',
                expires_in: config.tokens.access,
                refresh_token: new_refresh_token,
                scope: record.scope.join(' ')
            };
            if (id_token) response.id_token = id_token;
            return res.json(response);
        }

        if (grant_type === 'urn:ietf:params:oauth:grant-type:token-exchange') {
            // Token exchange: รองรับทั้ง JWT (JWS) และ JWE
            const subject_token = req.body.subject_token as string | undefined;
            const subject_token_type = req.body.subject_token_type as string | undefined;
            // Optional per-request override: request the issued access_token to be encrypted as JWE for this exchange
            // is_encrypted_jwe=true | 1 | yes (case-insensitive) => issue JWE access_token
            const is_encrypted_jwe = (req.body.is_encrypted_jwe as string | boolean | undefined);
            const actor_token = req.body.actor_token as string | undefined;
            const actor_token_type = req.body.actor_token_type as string | undefined;

            if (!subject_token || !subject_token_type) {
                return res.status(400).json({ error: 'invalid_request', error_description: 'subject_token and subject_token_type required' });
            }
            if (subject_token_type !== 'urn:ietf:params:oauth:token-type:access_token' && subject_token_type !== 'urn:ietf:params:oauth:token-type:jwt') {
                return res.status(400).json({ error: 'invalid_request', error_description: 'unsupported subject_token_type' });
            }

            try {
                let payload: any;

                // ตรวจสอบว่าเป็น JWE หรือ JWS
                // JWE มี 5 parts คั่นด้วย dots (header.encrypted_key.iv.ciphertext.tag)
                // JWS มี 3 parts (header.payload.signature)
                const parts = subject_token.split('.');

                // Determine if subject_token must be JWE: only via env policy
                const requireJwe = (config.oidc?.tokenExchange?.requireSubjectJwe ?? false);

                // Policy: require subject token to be JWE if configured/flagged
                if (requireJwe && parts.length !== 5) {
                    return res.status(400).json({ error: 'invalid_request', error_description: 'subject_token must be JWE (encrypted)' });
                }

                if (parts.length === 5) {
                    // JWE: ต้อง decrypt ก่อน
                    payload = await decryptJwe(subject_token);
                } else if (parts.length === 3) {
                    // JWS: verify signature
                    payload = await verifyJwt(subject_token);
                } else {
                    return res.status(400).json({ error: 'invalid_grant', error_description: 'invalid token format' });
                }

                // Validate payload
                if (!payload.sub) {
                    return res.status(400).json({ error: 'invalid_grant', error_description: 'subject_token missing sub claim' });
                }

                // Optional: verify actor_token if provided
                let actorSub: string | undefined;
                if (actor_token && actor_token_type) {
                    const actorParts = actor_token.split('.');
                    let actorPayload: any;
                    if (actorParts.length === 5) {
                        actorPayload = await decryptJwe(actor_token);
                    } else if (actorParts.length === 3) {
                        actorPayload = await verifyJwt(actor_token);
                    } else {
                        return res.status(400).json({ error: 'invalid_grant', error_description: 'invalid actor_token format' });
                    }
                    actorSub = actorPayload.sub;
                }

                // Issue new access token with original subject
                const nowSec = Math.floor(Date.now() / 1000);
                const newPayload: any = {
                    sub: payload.sub,
                    aud: client_id,
                    iat: nowSec
                };

                // Include original scope if present
                if (payload.scope) {
                    newPayload.scope = payload.scope;
                }

                // Include actor information if provided
                if (actorSub) {
                    newPayload.act = { sub: actorSub };
                }

                // Decide issued access token format per policy (env) with per-request override
                const requestIssueJwe = typeof is_encrypted_jwe === 'string'
                    ? ['true', '1', 'yes'].includes(is_encrypted_jwe.toLowerCase())
                    : Boolean(is_encrypted_jwe);
                const issueAsJwe = (config.oidc?.tokenExchange?.issueJweAccessToken ?? false) || requestIssueJwe;

                let access_token: string;
                if (issueAsJwe) {
                    access_token = await encryptJwe(newPayload);
                } else {
                    access_token = await signJwt(newPayload, config.tokens.access);
                }

                return res.json({
                    access_token,
                    issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
                    token_type: 'Bearer',
                    expires_in: config.tokens.access,
                    scope: payload.scope || undefined
                });
            } catch (error: any) {
                console.error('Token exchange error:', error);
                return res.status(400).json({
                    error: 'invalid_grant',
                    error_description: error.message || 'token verification/decryption failed'
                });
            }
        }

        return res.status(400).json({ error: 'unsupported_grant_type' });
    });

    return r;
}
