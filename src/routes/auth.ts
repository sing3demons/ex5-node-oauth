import { Router, Request, Response } from 'express';
import { requireCorrelationHeaders } from '../middleware/correlation.js';
import { getDb } from '../utils/db.js';
import { AuthenticationSessionRepo } from '../repositories/authenticationSessionRepo.js';
import { UsersRepo } from '../repositories/usersRepo.js';
import bcrypt from 'bcrypt';
import { ObjectId } from 'mongodb';

export function authRouter() {
  const r = Router();

  r.post('/api/auth/register', requireCorrelationHeaders, async (req: Request, res: Response) => {
    const { username, email, password } = req.body as { username: string; email: string; password: string };
    if (!username || !email || !password) return res.status(400).json({ error: 'invalid_request' });

    const db = getDb();
    const flows = new AuthenticationSessionRepo(db);
    const users = new UsersRepo(db);
    const { sessionId, transactionId } = req.correlation!;

    await flows.requireForHeaders(sessionId, transactionId);

    const exists = (await users.findByUsername(username)) || (await users.findByEmail(email));
    if (exists) return res.status(409).json({ error: 'conflict', error_description: 'User exists' });

    const password_hash = await bcrypt.hash(password, 12);
    const user = await users.create({ username, email, password_hash });

    await flows.markAuthenticated(sessionId, transactionId, user._id as ObjectId);
    res.status(201).json({ ok: true });
  });

  r.post('/api/auth/login', requireCorrelationHeaders, async (req: Request, res: Response) => {
    const { username, password } = req.body as { username?: string; email?: string; password: string };
    if (!username || !password) return res.status(400).json({ error: 'invalid_request' });

    const db = getDb();
    const flows = new AuthenticationSessionRepo(db);
    const users = new UsersRepo(db);
    const { sessionId, transactionId } = req.correlation!;

    await flows.requireForHeaders(sessionId, transactionId);

    const user = await users.findByUsername(username);
    if (!user) return res.status(401).json({ error: 'invalid_grant' });
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'invalid_grant' });

    await flows.markAuthenticated(sessionId, transactionId, user._id as ObjectId);
    res.json({ ok: true });
  });

  return r;
}
