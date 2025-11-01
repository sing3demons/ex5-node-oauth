import { Db, ObjectId } from 'mongodb';

export interface RefreshTokenRow {
  _id?: ObjectId;
  token_hash: string;
  jti: string;
  client_id: string;
  user_id: ObjectId;
  scope: string[];
  token_family_id: string;
  rotation_count: number;
  revoked: boolean;
  issued_at: Date;
  expires_at: Date;
  created_at: Date;
}

export class RefreshTokenRepo {
  constructor(private db: Db) {}
  col() { return this.db.collection<RefreshTokenRow>('refresh_tokens'); }

  async store(row: Omit<RefreshTokenRow, '_id' | 'created_at' | 'revoked' | 'rotation_count'>) {
    const now = new Date();
    const doc: RefreshTokenRow = { ...row, created_at: now, revoked: false, rotation_count: 0 };
    const res = await this.col().insertOne(doc);
    return { ...doc, _id: res.insertedId };
  }

  async findValidByHash(hash: string) {
    const now = new Date();
    return this.col().findOne({ token_hash: hash, revoked: false, expires_at: { $gt: now } });
  }

  async revokeByHash(hash: string, reason = 'rotated') {
    await this.col().updateOne({ token_hash: hash }, { $set: { revoked: true, revoked_reason: reason, revoked_at: new Date() } as any });
  }
}
