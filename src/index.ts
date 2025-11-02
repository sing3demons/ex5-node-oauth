import { config } from './config/env.js';
import { createApp } from './app.js';

async function main() {
  const app = await createApp();
  app.listen(config.server.port, () => {
    console.log(`Auth server listening on ${config.server.host}`);
  });
}

main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});


