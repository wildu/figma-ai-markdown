import Fastify from 'fastify';
import { loadConfig } from './config.js';
import { FsStore } from './store/fs-store.js';
import { healthRoute } from './routes/health.js';
import { ingestRoute } from './routes/ingest.js';
import { refreshRoute } from './routes/refresh.js';
import { publicRoutes } from './routes/public.js';
import { convertRoute } from './routes/convert.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? 'info' },
    bodyLimit: 50 * 1024 * 1024,
  });

  const store = new FsStore(cfg.dataDir, cfg.retainVersions);
  await store.init();

  await healthRoute(app, store);
  await ingestRoute(app, store, cfg);
  await refreshRoute(app, store, cfg);
  await convertRoute(app, store, cfg);
  await publicRoutes(app, store, cfg);

  await app.listen({ port: cfg.port, host: cfg.host });
  app.log.info(
    `figma-md-converter listening on http://${cfg.host}:${cfg.port} (read_access=${cfg.readAccess})`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
