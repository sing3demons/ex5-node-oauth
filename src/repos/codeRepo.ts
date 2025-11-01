import { Db, ObjectId } from 'mongodb';

export interface AuthorizationCode {
  _id?: ObjectId;
  code: string;
  client_id: string;
  user_id: ObjectId;
  redirect_uri: string;
  scope: string[];
  code_challenge?: string;
  code_challenge_method?: 'S256' | 'plain';
  nonce?: string;
  used: boolean;
  created_at: Date;
  expires_at: Date;
}

export class CodeRepo {
  constructor(private db: Db) {}
  col() { return this.db.collection<AuthorizationCode>('authorization_codes'); }

  async create(doc: Omit<AuthorizationCode, '_id' | 'used' | 'created_at'>) {
    const now = new Date();
    const row: AuthorizationCode = { ...doc, used: false, created_at: now };
    const res = await this.col().insertOne(row);
    return { ...row, _id: res.insertedId };
  }

  async findValid(code: string) {
    const now = new Date();
    return this.col().findOne({ code, used: false, expires_at: { $gt: now } });
  }

  async markUsed(code: string) {
    await this.col().updateOne({ code }, { $set: { used: true } });
  }
}
