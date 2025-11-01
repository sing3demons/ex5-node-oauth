import { Db } from 'mongodb';

export interface Client {
  client_id: string;
  client_secret_hash: string;
  client_name: string;
  client_type: 'confidential' | 'public';
  redirect_uris: string[];
  allowed_scopes: string[];
  default_scopes: string[];
  require_pkce: boolean;
  require_consent: boolean;
  status: 'active' | 'revoked';
}

export class ClientsRepo {
  constructor(private db: Db) {}
  col() { return this.db.collection<Client>('clients'); }

  async findActiveById(clientId: string) {
    return this.col().findOne({ client_id: clientId, status: 'active' });
  }
}
