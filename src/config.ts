import 'dotenv/config';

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
}

export function loadConfig(): AppConfig {
  const ingestSecret = process.env.INGEST_SECRET ?? '';
  if (!ingestSecret) {
    throw new Error('INGEST_SECRET is required (set it in .env).');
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
  };
}
