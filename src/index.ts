import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config/env.js';
import { connectDb } from './utils/db.js';
import { oidcRouter } from './routes/oidc.js';
import { oauthRouter } from './routes/oauth.js';
import { authRouter } from './routes/auth.js';

async function main() {
  await connectDb();

  const app = express();
  app.use(helmet());
  app.use(cors({ origin: (origin, cb) => {
    // Allow requests with no origin (e.g., curl, same-origin) and literal 'null' origin (e.g., file://)
    if (!origin || origin === 'null') return cb(null, true);

    if (config.cors.allowedOrigins.includes(origin)) return cb(null, true);
    console.warn(`CORS origin denied: ${origin}`);
    cb(new Error('Not allowed by CORS'));
  }}));
  app.use(express.json());
  // Parse HTML form posts
  app.use(express.urlencoded({ extended: false }));

  // Health
  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  // Routes
  app.use(oidcRouter());
  app.use(oauthRouter());
  app.use(authRouter());

  // Error handler
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  });

  app.listen(config.server.port, () => {
    console.log(`Auth server listening on ${config.server.host}`);
  });
}

main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
