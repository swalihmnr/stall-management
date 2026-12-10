import { env } from './config/env.js';
import { connectDatabase } from './config/database.js';
import { getSigningKeys } from './config/crypto.js';
import { seedInitialData } from './config/seed.js';
import { createApp } from './app.js';

async function bootstrap() {
  await connectDatabase();
  getSigningKeys();
  await seedInitialData();

  const app = createApp();
  app.listen(env.port, '0.0.0.0', () => {
    console.log(
      `[Subscription-Server] Listening on http://0.0.0.0:${env.port} (${env.nodeEnv})`
    );
  });
}

bootstrap().catch((err) => {
  console.error('[Subscription-Server] Fatal startup error:', err);
  process.exit(1);
});

