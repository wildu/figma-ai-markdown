import type { FastifyInstance } from 'fastify';
import { FsStore } from '../store/fs-store.js';
import { checkSharedSecret } from '../auth.js';
import type { AppConfig } from '../config.js';
import { buildAdapter } from '../llm/index.js';
import { buildSystemPrompt, buildUserPrompt, extractJson } from '../llm/prompts.js';

export async function convertRoute(
  app: FastifyInstance,
  store: FsStore,
  cfg: AppConfig,
): Promise<void> {
  // CORS preflight
  app.options('/convert', async (_req, reply) => {
    reply
      .header('Access-Control-Allow-Origin', '*')
      .header('Access-Control-Allow-Methods', 'POST, OPTIONS')
      .header(
        'Access-Control-Allow-Headers',
        'Content-Type, X-Ingest-Secret, Authorization, ngrok-skip-browser-warning',
      )
      .code(204)
      .send();
  });

  app.post('/convert', async (req, reply) => {
    reply.header('Access-Control-Allow-Origin', '*');

    if (!checkSharedSecret(req, cfg.ingestSecret)) {
      reply.code(401).send({ error: 'unauthorized' });
      return;
    }

    const body = (req.body ?? {}) as { input?: unknown };
    const input = typeof body.input === 'string' ? body.input.trim() : '';
    if (!input) {
      reply.code(400).send({ error: 'missing_input', message: 'Body must include `input` string.' });
      return;
    }

    // Shortcut: if the input is already a valid ViewSpec JSON, return as-is.
    const shortcut = tryParseAsViewSpec(input);
    if (shortcut) {
      reply.code(200).send({ ok: true, mode: 'auto', viewSpec: shortcut, source: 'passthrough' });
      return;
    }

    // Pull the latest design system from disk.
    const ds = await store.readPublic('latest', 'design-system.md');
    if (!ds) {
      reply.code(409).send({
        error: 'no_design_system',
        message: 'No design system found. Run "Send design system" (POST /ingest) first.',
      });
      return;
    }
    const designSystemMarkdown = ds.body.toString('utf-8');

    // Manual mode: no API key configured. Return the prompt for the user to
    // paste into Claude.ai / ChatGPT / Cursor manually.
    const hasKey =
      (cfg.llm.provider === 'anthropic' && cfg.llm.anthropicKey) ||
      (cfg.llm.provider === 'openai' && cfg.llm.openaiKey);
    if (!hasKey) {
      reply.code(200).send({
        ok: true,
        mode: 'manual',
        prompt:
          buildSystemPrompt({ designSystemMarkdown }) +
          '\n\n---\n\n' +
          buildUserPrompt(input),
      });
      return;
    }

    // Auto mode: call the configured LLM.
    let llmOutput: string;
    try {
      const adapter = buildAdapter(cfg.llm);
      llmOutput = await adapter.complete({
        system: buildSystemPrompt({ designSystemMarkdown }),
        user: buildUserPrompt(input),
      });
    } catch (err) {
      req.log.error({ err }, 'LLM call failed');
      reply.code(502).send({
        error: 'llm_failed',
        message: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const jsonText = extractJson(llmOutput);
    const parsed = tryParseAsViewSpec(jsonText);
    if (!parsed) {
      reply.code(502).send({
        error: 'llm_invalid_output',
        message: 'LLM returned something that is not a valid ViewSpec.',
        raw: llmOutput.slice(0, 2000),
      });
      return;
    }

    reply.code(200).send({ ok: true, mode: 'auto', viewSpec: parsed, source: 'llm' });
  });
}

function tryParseAsViewSpec(text: string): unknown | null {
  try {
    const parsed = JSON.parse(text);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as { name?: unknown }).name === 'string' &&
      (parsed as { root?: unknown }).root &&
      typeof (parsed as { root?: unknown }).root === 'object'
    ) {
      return parsed;
    }
  } catch {
    /* ignore */
  }
  return null;
}
