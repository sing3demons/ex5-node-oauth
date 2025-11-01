#!/usr/bin/env tsx
import bcrypt from 'bcrypt';
import { MongoClient } from 'mongodb';

// Usage: tsx src/scripts/seed-client.ts \
//   --mongo "mongodb://localhost:27017/ex5_node_oauth" \
//   --client-id my-client \
//   --client-secret my-secret \
//   --redirect-uris "http://localhost:5173/callback" \
//   --type confidential \
//   --require-pkce true \
//   --auth-method html
//   --external-login-url "http://localhost:5174/login"

function getArg(name: string, fallback?: string) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

async function main() {
  const mongo = getArg('mongo', process.env.MONGODB_URI || 'mongodb://localhost:27017/ex5_node_oauth')!;
  const clientId = getArg('client-id');
  const clientSecret = getArg('client-secret');
  const redirectUris = (getArg('redirect-uris') || '').split(',').map(s => s.trim()).filter(Boolean);
  const type = (getArg('type', 'confidential') as 'confidential'|'public');
  const requirePkce = (getArg('require-pkce', 'true') === 'true');
  const authMethod = (getArg('auth-method', 'api') as 'html'|'api'|'redirect');
  const externalLoginUrl = getArg('external-login-url');

  if (!clientId || !clientSecret || redirectUris.length === 0) {
    console.error('Missing required args. See file header for usage.');
    process.exit(1);
  }

  const client = new MongoClient(mongo);
  await client.connect();
  const db = client.db();

  const hash = await bcrypt.hash(clientSecret, 12);

  await db.collection('clients').updateOne(
    { client_id: clientId },
    {
      $set: {
        client_id: clientId,
        client_secret_hash: hash,
        client_name: clientId,
        client_type: type,
        redirect_uris: redirectUris,
        allowed_scopes: ['openid','profile','email','offline_access'],
        default_scopes: ['openid'],
        require_pkce: requirePkce,
        require_consent: false,
        auth_method: authMethod,
        external_login_url: externalLoginUrl,
        status: 'active'
      }
    },
    { upsert: true }
  );

  console.log('Client seeded:', clientId);
  await client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
