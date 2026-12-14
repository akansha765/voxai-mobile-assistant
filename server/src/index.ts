import 'dotenv/config';
import { loadConfig } from './config.js';
import { createProviders } from './providers/index.js';
import { buildServer } from './server.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const providers = createProviders(config);
  const app = await buildServer({ config, providers });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.PORT, host: config.HOST });
  app.log.info(
    { llm: providers.llm.name, stt: providers.stt.name, tts: providers.tts.name },
    `VoxAI server ready on ws://${config.HOST}:${config.PORT}/v1/stream`,
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
