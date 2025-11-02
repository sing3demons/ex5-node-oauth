import { MongoClient, Db } from 'mongodb';
import { config } from '../config/env.js';

let client: MongoClient | null = null;
let database: Db | null = null;

export async function connectDb(): Promise<Db> {
  if (database) return database;
  client = new MongoClient(config.db.uri);
  await client.connect();
  database = client.db();
  await ensureIndexes(database);
  return database;
}

export function getDb(): Db {
  if (!database) throw new Error('DB not initialized. Call connectDb() first.');
  return database;
}

async function ensureIndexes(db: Db) {
  // users
  await db.collection('users').createIndex({ username: 1 }, { unique: true });
  await db.collection('users').createIndex({ email: 1 }, { unique: true });

  // clients
  await db.collection('clients').createIndex({ client_id: 1 }, { unique: true });

  // authorization_codes
  await db.collection('authorization_codes').createIndex({ code: 1 }, { unique: true });
  await db
    .collection('authorization_codes')
    .createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });

  // refresh_tokens
  await db.collection('refresh_tokens').createIndex({ token_hash: 1 }, { unique: true });
  await db.collection('refresh_tokens').createIndex({ jti: 1 }, { unique: true });
  await db.collection('refresh_tokens').createIndex({ user_id: 1, client_id: 1 });
  await db
    .collection('refresh_tokens')
    .createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });

  // authentication_sessions (ephemeral correlation state)
  await db.collection('authentication_sessions').createIndex({ session_id: 1 }, { unique: true });
  await db.collection('authentication_sessions').createIndex({ session_id: 1, transaction_id: 1 });
  await db
    .collection('authentication_sessions')
    .createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });

  // Backward-compatibility: create TTL on legacy collection if present
  try {
    await db.collection('auth_flows').createIndex({ session_id: 1 }, { unique: true });
    await db.collection('auth_flows').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });
  } catch {
    // ignore if collection doesn't exist
  }
}
