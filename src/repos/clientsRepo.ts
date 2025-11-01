import { Db } from 'mongodb';

export interface Client {
  client_id: string;
  client_secret_hash: string;
  client_name: string;
  client_type: 'confidential' | 'public';
  redirect_uris: string[];
  // When auth_method === 'redirect', send the user-agent to this URL to perform login UI externally
  // The external page should POST the credentials back to our `/oauth/authorize/continue` endpoint
  // including the provided correlation and authorize parameters.
  external_login_url?: string;
  allowed_scopes: string[];
  default_scopes: string[];
  require_pkce: boolean;
  require_consent: boolean;
  auth_method: 'html' | 'api' | 'redirect'; // html=inline form, api=JSON only, redirect=external login page
  status: 'active' | 'revoked';
}

export class ClientsRepo {
  constructor(private db: Db) {}
  col() { return this.db.collection<Client>('clients'); }

  async findActiveById(clientId: string) {
    return this.col().findOne({ client_id: clientId, status: 'active' });
  }
}
