import { Db, ObjectId, WithId } from 'mongodb';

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
  constructor(private db: Db) {}

  col() {
    return this.db.collection<AuthenticationSession>('authentication_sessions');
  }

  async upsertPending(flow: Omit<AuthenticationSession, '_id' | 'authenticated' | 'status' | 'created_at' | 'last_updated_at'>) {
    const now = new Date();
    const existing = await this.col().findOne({ session_id: flow.session_id });
    if (!existing) {
      await this.col().insertOne({
        ...flow,
        authenticated: false,
        status: 'pending',
        created_at: now,
        last_updated_at: now
      });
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
    await this.col().updateOne(
      { _id: existing._id },
      { $set: { last_updated_at: now } }
    );
  }

  async requireForHeaders(sessionId: string, transactionId: string): Promise<WithId<AuthenticationSession>> {
    const flow = await this.col().findOne({ session_id: sessionId });
    if (!flow) throw new Error('session_not_found');
    if (flow.transaction_id !== transactionId) throw new Error('invalid_transaction');
    return flow as WithId<AuthenticationSession>;
  }

  async markAuthenticated(sessionId: string, transactionId: string, userId: ObjectId) {
    const now = new Date();
    const value = await this.col().findOneAndUpdate(
      { session_id: sessionId, transaction_id: transactionId, status: { $in: ['pending', 'authenticated'] } },
      { $set: { authenticated: true, user_id: userId, status: 'authenticated', last_updated_at: now } },
      { returnDocument: 'after' }
    );
    // const value = (ret as unknown as { value: AuthenticationSession | null }).value;
    if (!value) throw new Error('invalid_session_state');
    return value;
  }

  async completeWithCode(sessionId: string, transactionId: string) {
    const now = new Date();
    const value = await this.col().findOneAndUpdate(
      { session_id: sessionId, transaction_id: transactionId, status: 'authenticated' },
      { $set: { status: 'completed', last_updated_at: now } },
      { returnDocument: 'after' }
    );
    // const value = (ret as unknown as { value: AuthenticationSession | null }).value;
    if (!value) throw new Error('invalid_session_state');
    return value;
  }
}
