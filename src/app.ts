import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config/env.js';
import { connectDb } from './utils/db.js';
import { oidcRouter } from './routes/oidc.js';
import { oauthRouter } from './routes/oauth.js';
import { authRouter } from './routes/auth.js';

export async function createApp() {
  await connectDb();

  const app = express();
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || origin === 'null') return cb(null, true);
        if (config.cors.allowedOrigins.includes(origin)) return cb(null, true);
        console.warn(`CORS origin denied: ${origin}`);
        cb(new Error('Not allowed by CORS'));
      }
    })
  );
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  app.use(oidcRouter());
  app.use(oauthRouter());
  app.use(authRouter());

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  });

  return app;
}
