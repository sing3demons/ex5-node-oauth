import { Db, Filter, ObjectId, OptionalId, UpdateFilter, WithId } from 'mongodb';
import { ILogger, LogAction } from '../utils/structuredLogger';
import { th } from 'zod/v4/locales';

export type AuthSessionStatus = 'pending' | 'authenticated' | 'completed';

export interface AuthenticationSession {
  _id?: ObjectId;
  session_id: string; // X-Session-Id
  transaction_id: string; // X-Transaction-Id (must match authorize)
  client_id: string;
  redirect_uri: string;
  scope: string[];
  code_challenge?: string;
  code_challenge_method?: 'S256' | 'plain';
  nonce?: string;
  authenticated: boolean;
  user_id?: ObjectId;
  status: AuthSessionStatus;
  created_at: Date;
  last_updated_at: Date;
  expires_at: Date; // TTL
}

export class AuthenticationSessionRepo {
  constructor(private db: Db, private logger?: ILogger) { }

  col() {
    return this.db.collection<AuthenticationSession>('authentication_sessions');
  }
  private readonly collection = 'authentication_sessions';

  async upsertPending(flow: Omit<AuthenticationSession, '_id' | 'authenticated' | 'status' | 'created_at' | 'last_updated_at'>) {
    const start = performance.now();
    const now = new Date();
    const filter: Filter<AuthenticationSession> = { session_id: flow.session_id };
    const rawData = `${this.collection}.findOne(${JSON.stringify(
      filter
    ).replace(/"/g, "'")})`;

    this.logger?.setDependencyMetadata({ dependency: this.collection })?.debug(LogAction.DB_REQUEST("->", "read"), rawData);
    const existing = await this.col().findOne({ session_id: flow.session_id });
    this.logger?.setDependencyMetadata({
      responseTime: performance.now() - start,
      dependency: this.collection,
    })?.debug(LogAction.DB_REQUEST("<-", "read"), { result: existing || null });
    if (!existing) {
      const _start = performance.now();

      const doc: OptionalId<AuthenticationSession> = {
        ...flow,
        authenticated: false,
        status: 'pending',
        created_at: now,
        last_updated_at: now
      }
      const jsonDocument = JSON.stringify(doc).replace(/"/g, "'");
      const rawData = `${this.collection}.insertOne(${jsonDocument})`;

      this.logger?.debug(LogAction.DB_REQUEST("->", "insert"), rawData);
      const result = await this.col().insertOne(doc);
      this.logger?.setDependencyMetadata({
        responseTime: performance.now() - _start,
      })?.debug(LogAction.DB_REQUEST("<-", "insert"), { result });
      return;
    }
    // Must match transaction and not be completed
    if (existing.transaction_id !== flow.transaction_id) {
      throw new Error('invalid_transaction');
    }
    if (existing.status === 'completed') {
      throw new Error('session_completed');
    }
    // Update last seen parameters (optional)
    const _start = performance.now();
    this.logger?.debug(LogAction.DB_REQUEST("->", "update"), `db.authentication_sessions.updateOne({ _id: ${existing._id} }, { $set: { ... } })`);
    const result = await this.col().updateOne(
      { _id: existing._id },
      { $set: { last_updated_at: now } }
    );
    this.logger?.setDependencyMetadata({
      responseTime: performance.now() - _start,
    })?.debug(LogAction.DB_REQUEST("<-", "update"), { result });
  }

  async requireForHeaders(sessionId: string, transactionId: string): Promise<WithId<AuthenticationSession>> {
    const _start = performance.now();
    this.logger?.debug(LogAction.DB_REQUEST("->", "read"), `db.authentication_sessions.findOne({ session_id: ${sessionId} })`);
    const flow = await this.col().findOne({ session_id: sessionId });
    this.logger?.setDependencyMetadata({
      responseTime: performance.now() - _start,
    })?.debug(LogAction.DB_REQUEST("<-", "read"), { result: flow || null });

    if (!flow) throw new Error('session_not_found');
    if (flow.transaction_id !== transactionId) throw new Error('invalid_transaction');
    return flow as WithId<AuthenticationSession>;
  }

  async markAuthenticated(sessionId: string, transactionId: string, userId: ObjectId) {
    const _start = performance.now();
    const now = new Date();
    const filter: Filter<AuthenticationSession> = { session_id: sessionId, transaction_id: transactionId, status: { $in: ['pending', 'authenticated'] } };
    const update: UpdateFilter<AuthenticationSession> = { $set: { authenticated: true, user_id: userId, status: 'authenticated', last_updated_at: now } };
    const options = { returnDocument: 'after' as const };
    const rawData = `db.${this.collection}.findOneAndUpdate(${JSON.stringify(
      filter
    ).replace(/"/g, "'")},${JSON.stringify(update).replace(/"/g, "'")}${options ? "," + JSON.stringify(options).replace(/"/g, "'") : ""
      })`;
    this.logger?.debug(LogAction.DB_REQUEST("->", "update"), rawData);
    const value = await this.col().findOneAndUpdate(
      filter,
      update,
      options
    );
    this.logger?.setDependencyMetadata({
      responseTime: performance.now() - _start,
      dependency: this.collection,
    })?.debug(LogAction.DB_REQUEST("<-", "update"), { result: value || null });
    if (!value) throw new Error('invalid_session_state');
    return value;
  }

  async completeWithCode(sessionId: string, transactionId: string) {
    const _start = performance.now();
    const now = new Date();
    const filter: Filter<AuthenticationSession> = { session_id: sessionId, transaction_id: transactionId, status: 'authenticated' };
    const update: UpdateFilter<AuthenticationSession> = { $set: { status: 'completed', last_updated_at: now } };
    const options = { returnDocument: 'after' as const };

    const rawData = `db.${this.collection}.findOneAndUpdate(${JSON.stringify(
      filter
    ).replace(/"/g, "'")},${JSON.stringify(update).replace(/"/g, "'")}${options ? "," + JSON.stringify(options).replace(/"/g, "'") : ""
      })`;
    this.logger?.debug(LogAction.DB_REQUEST("->", "update"), rawData);
    const value = await this.col().findOneAndUpdate(
      filter,
      update,
      options
    );
    this.logger?.setDependencyMetadata({
      dependency: this.collection,
      responseTime: performance.now() - _start,
    })?.debug(LogAction.DB_REQUEST("<-", "update"), { result: value || null });
    // const value = (ret as unknown as { value: AuthenticationSession | null }).value;
    if (!value) throw new Error('invalid_session_state');
    return value;
  }
}
