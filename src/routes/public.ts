import type { FastifyInstance } from 'fastify';
import { FsStore } from '../store/fs-store.js';
import { checkBearer } from '../auth.js';
import type { AppConfig } from '../config.js';

export async function publicRoutes(
  app: FastifyInstance,
  store: FsStore,
  cfg: AppConfig,
): Promise<void> {
  const requireRead = cfg.readAccess === 'token';

  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/latest') && !req.url.startsWith('/versions')) return;
    // CORS preflight — let it through without auth so cross-origin GETs work.
    if (req.method === 'OPTIONS') {
      reply
        .header('Access-Control-Allow-Origin', '*')
        .header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        .header(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, ngrok-skip-browser-warning',
        )
        .code(204)
        .send();
      return;
    }
    if (requireRead) {
      if (!cfg.readToken || !checkBearer(req, cfg.readToken)) {
        reply.code(401).send({ error: 'unauthorized' });
      }
    }
  });

  // Register OPTIONS so Fastify accepts the method on these paths.
  app.options('/latest/*', async () => {});
  app.options('/versions/:version/*', async () => {});

  app.addHook('onSend', async (req, reply, payload) => {
    if (req.url.startsWith('/latest')) {
      reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
      reply.header('Access-Control-Allow-Origin', '*');
    } else if (req.url.startsWith('/versions')) {
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      reply.header('Access-Control-Allow-Origin', '*');
    }
    return payload;
  });

  app.get('/latest/*', async (req, reply) => {
    const rel = (req.params as { '*': string })['*'] || 'design-system.md';
    const result = await store.readPublic('latest', rel);
    if (!result) {
      reply.code(404).send({ error: 'not_found' });
      return;
    }
    reply.header('Content-Type', result.contentType).send(result.body);
  });

  app.get('/versions/:version/*', async (req, reply) => {
    const { version } = req.params as { version: string };
    const rel = (req.params as { '*': string })['*'] || 'design-system.md';
    if (!/^[a-f0-9]{6,64}$/.test(version)) {
      reply.code(400).send({ error: 'invalid_version' });
      return;
    }
    const result = await store.readPublic({ version }, rel);
    if (!result) {
      reply.code(404).send({ error: 'not_found' });
      return;
    }
    reply.header('Content-Type', result.contentType).send(result.body);
  });
}
