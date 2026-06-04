import 'dotenv/config';

export type LlmProvider = 'anthropic' | 'openai';

export interface AppConfig {
  port: number;
  host: string;
  ingestSecret: string;
  figmaToken: string | null;
  figmaFileKey: string | null;
  readAccess: 'public' | 'token';
  readToken: string | null;
  dataDir: string;
  retainVersions: number;
  llm: {
    provider: LlmProvider;
    model: string;
    anthropicKey: string | null;
    openaiKey: string | null;
  };
}

const DEFAULT_MODELS: Record<LlmProvider, string> = {
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-4o',
};

export function loadConfig(): AppConfig {
  const ingestSecret = process.env.INGEST_SECRET ?? '';
  if (!ingestSecret) {
    throw new Error('INGEST_SECRET is required (set it in .env).');
  }
  const provider = (process.env.LLM_PROVIDER ?? 'anthropic') as LlmProvider;
  if (provider !== 'anthropic' && provider !== 'openai') {
    throw new Error(`LLM_PROVIDER must be "anthropic" or "openai", got "${provider}".`);
  }
  return {
    port: Number(process.env.PORT ?? 8787),
    host: process.env.HOST ?? '127.0.0.1',
    ingestSecret,
    figmaToken: process.env.FIGMA_TOKEN || null,
    figmaFileKey: process.env.FIGMA_FILE_KEY || null,
    readAccess: (process.env.READ_ACCESS ?? 'public') === 'token' ? 'token' : 'public',
    readToken: process.env.READ_TOKEN || null,
    dataDir: process.env.DATA_DIR ?? './data',
    retainVersions: Number(process.env.RETAIN_VERSIONS ?? 50),
    llm: {
      provider,
      model: process.env.LLM_MODEL || DEFAULT_MODELS[provider],
      anthropicKey: process.env.ANTHROPIC_API_KEY || null,
      openaiKey: process.env.OPENAI_API_KEY || null,
    },
  };
}
