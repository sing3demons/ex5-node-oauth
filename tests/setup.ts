import { config } from 'dotenv';

// Load environment variables before running tests
config();

// Ensure required RSA keys are present
if (!process.env.RSA_PRIVATE_KEY || !process.env.RSA_PUBLIC_KEY) {
  throw new Error('RSA keys not found in environment. Run `npm run keys:generate` to generate them.');
}
