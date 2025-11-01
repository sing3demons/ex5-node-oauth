import { SignJWT, jwtVerify, JWTPayload, importSPKI, importPKCS8, KeyLike, exportJWK, calculateJwkThumbprint, JWK } from 'jose';
import { config } from '../config/env.js';

let privateKey: Promise<KeyLike> | null = null;
let publicKey: Promise<KeyLike> | null = null;

async function getPrivateKey() {
  if (!privateKey) {
    privateKey = importPKCS8(config.rsa.privateKeyPem, 'RS256');
  }
  return privateKey;
}

async function getPublicKey() {
  if (!publicKey) {
    publicKey = importSPKI(config.rsa.publicKeyPem, 'RS256');
  }
  return publicKey;
}

export async function signJwt(payload: JWTPayload, expiresInSec: number): Promise<string> {
  const key = await getPrivateKey();
  const jwt = await new SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuer(config.oidc.issuer)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + expiresInSec)
    .sign(key);
  return jwt;
}

export async function verifyJwt<T extends JWTPayload>(token: string): Promise<T> {
  const key = await getPublicKey();
  const { payload } = await jwtVerify(token, key, { issuer: config.oidc.issuer });
  return payload as T;
}

export async function getJwks(): Promise<{ keys: (JWK & { kid: string })[] }> {
  const pub = await getPublicKey();
  const jwk = await exportJWK(pub);
  // Calculate a deterministic kid from the jwk thumbprint
  const kid = await calculateJwkThumbprint(jwk, 'sha256');
  return { keys: [{ ...(jwk as JWK), kid }] };
}
