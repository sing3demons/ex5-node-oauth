import { Db, ObjectId } from 'mongodb';

export interface User {
  _id?: ObjectId;
  username: string;
  email: string;
  email_verified: boolean;
  password_hash: string;
  profile?: Record<string, unknown>;
  status: 'active' | 'suspended' | 'deleted';
  created_at: Date;
  updated_at: Date;
}

export class UsersRepo {
  constructor(private db: Db) {}
  col() { return this.db.collection<User>('users'); }

  async findByUsername(username: string) {
    return this.col().findOne({ username, status: 'active' });
  }
  async findByEmail(email: string) {
    return this.col().findOne({ email, status: 'active' });
  }
  async create(u: { username: string; email: string; password_hash: string; profile?: Record<string, unknown> }) {
    const now = new Date();
    const doc: User = { ...u, email_verified: false, status: 'active', created_at: now, updated_at: now };
    const res = await this.col().insertOne(doc);
    return { ...doc, _id: res.insertedId };
  }
}
