import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('http://localhost:3000'),

  MONGODB_URI: z.string().min(1),

  RSA_PRIVATE_KEY: z.string().min(1),
  RSA_PUBLIC_KEY: z.string().min(1),

  ISSUER: z.string().url(),

  ACCESS_TOKEN_EXPIRY: z.coerce.number().default(3600),
  REFRESH_TOKEN_EXPIRY: z.coerce.number().default(2592000),
  AUTH_CODE_EXPIRY: z.coerce.number().default(600),
  SESSION_TOKEN_EXPIRY: z.coerce.number().default(900),

  BCRYPT_ROUNDS: z.coerce.number().min(10).max(15).default(12),
  REQUIRE_PKCE: z
    .string()
    .transform((v) => v === 'true')
    .or(z.boolean())
    .default(false as unknown as string) as unknown as z.ZodBoolean,

  ALLOWED_ORIGINS: z
    .string()
    .transform((v) => v.split(',').map((s) => s.trim()))
    .default('http://localhost:3000'),

  // Token Exchange policy flags
  TOKEN_EXCHANGE_REQUIRE_SUBJECT_JWE: z
    .string()
    .transform((v) => v === 'true')
    .or(z.boolean())
    .default(false as unknown as string) as unknown as z.ZodBoolean,
  TOKEN_EXCHANGE_ISSUE_JWE_ACCESS: z
    .string()
    .transform((v) => v === 'true')
    .or(z.boolean())
    .default(false as unknown as string) as unknown as z.ZodBoolean
});

export const env = envSchema.parse(process.env);

export const config = {
  env: env.NODE_ENV,
  server: {
    port: env.PORT,
    host: env.HOST
  },
  db: {
    uri: env.MONGODB_URI
  },
  rsa: {
    privateKeyPem: env.RSA_PRIVATE_KEY.replace(/\\n/g, '\n'),
    publicKeyPem: env.RSA_PUBLIC_KEY.replace(/\\n/g, '\n')
  },
  oidc: {
    issuer: env.ISSUER,
    requirePkce: env.REQUIRE_PKCE,
    supportedScopes: ['openid', 'profile', 'email', 'offline_access'],
    tokenExchange: {
      requireSubjectJwe: env.TOKEN_EXCHANGE_REQUIRE_SUBJECT_JWE,
      issueJweAccessToken: env.TOKEN_EXCHANGE_ISSUE_JWE_ACCESS
    }
  },
  tokens: {
    access: env.ACCESS_TOKEN_EXPIRY,
    refresh: env.REFRESH_TOKEN_EXPIRY,
    authCode: env.AUTH_CODE_EXPIRY,
    session: env.SESSION_TOKEN_EXPIRY
  },
  security: {
    bcryptRounds: env.BCRYPT_ROUNDS
  },
  cors: {
    allowedOrigins: env.ALLOWED_ORIGINS
  }
};
