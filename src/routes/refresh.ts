import type { FastifyInstance } from 'fastify';
import { FsStore } from '../store/fs-store.js';
import { runAndPersist } from '../pipeline.js';
import { checkSharedSecret } from '../auth.js';
import type { AppConfig } from '../config.js';
import { fetchFigmaSnapshot } from '../ingesters/rest-figma.js';

export async function refreshRoute(
  app: FastifyInstance,
  store: FsStore,
  cfg: AppConfig,
): Promise<void> {
  app.post('/refresh', async (req, reply) => {
    if (!checkSharedSecret(req, cfg.ingestSecret)) {
      reply.code(401).send({ error: 'unauthorized' });
      return;
    }
    if (!cfg.figmaToken || !cfg.figmaFileKey) {
      reply.code(400).send({
        error: 'rest_ingester_not_configured',
        message:
          'FIGMA_TOKEN and FIGMA_FILE_KEY must be set for REST ingestion. Use POST /ingest from the Figma plugin instead.',
      });
      return;
    }

    try {
      const snapshot = await fetchFigmaSnapshot({
        token: cfg.figmaToken,
        fileKey: cfg.figmaFileKey,
      });
      const { bundle, wroteNewVersion } = await runAndPersist(snapshot, store);
      reply.code(200).send({
        ok: true,
        content_hash: bundle.contentHash,
        short_hash: bundle.shortHash,
        wrote_new_version: wroteNewVersion,
        stats: bundle.manifest.stats,
      });
    } catch (err) {
      req.log.error({ err }, 'refresh failure');
      reply.code(500).send({
        error: 'refresh_failed',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
