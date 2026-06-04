import type { FastifyInstance } from 'fastify';
import { FsStore } from '../store/fs-store.js';

export async function healthRoute(app: FastifyInstance, store: FsStore): Promise<void> {
  app.get('/health', async (_req, reply) => {
    const state = await store.readState();
    const failing = state.recentFailures >= 3;
    reply.code(failing ? 503 : 200).send({
      ok: !failing,
      last_refresh_at: state.lastRefreshAt,
      last_refresh_status: state.lastRefreshStatus,
      last_refresh_error: state.lastRefreshError,
      recent_failures: state.recentFailures,
      current_hash: state.current?.contentHash ?? null,
      current_short_hash: state.current?.shortHash ?? null,
    });
  });

  app.get('/version', async () => {
    const { GENERATOR_VERSION } = await import('../pipeline.js');
    return { generator_version: GENERATOR_VERSION };
  });
}
