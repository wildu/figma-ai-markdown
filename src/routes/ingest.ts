import type { FastifyInstance } from 'fastify';
import { FsStore } from '../store/fs-store.js';
import { runAndPersist } from '../pipeline.js';
import { checkSharedSecret } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { RawSnapshot } from '../core/types.js';
import { validateRawSnapshot } from '../ingesters/validate-raw.js';

export async function ingestRoute(
  app: FastifyInstance,
  store: FsStore,
  cfg: AppConfig,
): Promise<void> {
  app.options('/ingest', async (req, reply) => {
    reply
      .header('Access-Control-Allow-Origin', '*')
      .header('Access-Control-Allow-Methods', 'POST, OPTIONS')
      .header('Access-Control-Allow-Headers', 'Content-Type, X-Ingest-Secret, Authorization, ngrok-skip-browser-warning')
      .code(204)
      .send();
  });

  app.post('/ingest', async (req, reply) => {
    reply.header('Access-Control-Allow-Origin', '*');
    if (!checkSharedSecret(req, cfg.ingestSecret)) {
      reply.code(401).send({ error: 'unauthorized' });
      return;
    }
    let snapshot: RawSnapshot;
    try {
      snapshot = validateRawSnapshot(req.body);
    } catch (err) {
      reply.code(400).send({
        error: 'invalid_snapshot',
        message: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    try {
      const { bundle, wroteNewVersion } = await runAndPersist(snapshot, store);
      reply.code(200).send({
        ok: true,
        content_hash: bundle.contentHash,
        short_hash: bundle.shortHash,
        wrote_new_version: wroteNewVersion,
        stats: bundle.manifest.stats,
      });
    } catch (err) {
      req.log.error({ err }, 'ingest pipeline failure');
      reply.code(500).send({
        error: 'pipeline_failed',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
