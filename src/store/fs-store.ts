import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { RenderedBundle } from '../core/render/index.js';

export interface SnapshotMeta {
  contentHash: string;
  shortHash: string;
  generatedAt: string;
  sourceFileId: string;
  sourceFileName: string;
}

export interface StoreState {
  lastRefreshAt: string | null;
  lastRefreshStatus: 'ok' | 'failed' | 'never';
  lastRefreshError: string | null;
  recentFailures: number;
  current: SnapshotMeta | null;
  lineage: SnapshotMeta[];
}

const STATE_FILE = 'state.json';
const LATEST = 'latest';
const VERSIONS = 'versions';

export class FsStore {
  constructor(
    private readonly dataDir: string,
    private readonly retainVersions: number,
  ) {}

  async init(): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.mkdir(path.join(this.dataDir, LATEST), { recursive: true });
    await fs.mkdir(path.join(this.dataDir, VERSIONS), { recursive: true });
    try {
      await this.readState();
    } catch {
      await this.writeState({
        lastRefreshAt: null,
        lastRefreshStatus: 'never',
        lastRefreshError: null,
        recentFailures: 0,
        current: null,
        lineage: [],
      });
    }
  }

  async readState(): Promise<StoreState> {
    const buf = await fs.readFile(path.join(this.dataDir, STATE_FILE), 'utf-8');
    return JSON.parse(buf) as StoreState;
  }

  private async writeState(state: StoreState): Promise<void> {
    await fs.writeFile(
      path.join(this.dataDir, STATE_FILE),
      JSON.stringify(state, null, 2),
      'utf-8',
    );
  }

  /**
   * Persist a successful refresh.
   * Returns whether a new version snapshot was written (false if hash unchanged).
   */
  async commitSuccess(bundle: RenderedBundle): Promise<{ wroteNewVersion: boolean }> {
    const state = await this.readState();
    const versionDir = path.join(this.dataDir, VERSIONS, bundle.shortHash);
    const isNew = state.current?.contentHash !== bundle.contentHash;

    if (isNew) {
      await fs.mkdir(versionDir, { recursive: true });
      await this.writeBundle(versionDir, bundle);
    }

    // /latest always points at the freshest content (even on unchanged hash we
    // bump generated_at by rewriting it; AC-16).
    const latestDir = path.join(this.dataDir, LATEST);
    await fs.rm(latestDir, { recursive: true, force: true });
    await fs.mkdir(latestDir, { recursive: true });
    await this.writeBundle(latestDir, bundle);

    const meta: SnapshotMeta = {
      contentHash: bundle.contentHash,
      shortHash: bundle.shortHash,
      generatedAt: bundle.manifest.generatedAt,
      sourceFileId: bundle.manifest.sourceFileId,
      sourceFileName: bundle.manifest.sourceFileName,
    };

    let lineage = state.lineage;
    if (isNew) {
      lineage = [meta, ...state.lineage.filter((l) => l.contentHash !== meta.contentHash)];
      if (lineage.length > this.retainVersions) {
        const drop = lineage.slice(this.retainVersions);
        lineage = lineage.slice(0, this.retainVersions);
        for (const d of drop) {
          await fs.rm(path.join(this.dataDir, VERSIONS, d.shortHash), {
            recursive: true,
            force: true,
          });
        }
      }
    }

    await this.writeState({
      lastRefreshAt: bundle.manifest.generatedAt,
      lastRefreshStatus: 'ok',
      lastRefreshError: null,
      recentFailures: 0,
      current: meta,
      lineage,
    });

    return { wroteNewVersion: isNew };
  }

  async commitFailure(error: string): Promise<void> {
    const state = await this.readState();
    await this.writeState({
      ...state,
      lastRefreshAt: new Date().toISOString(),
      lastRefreshStatus: 'failed',
      lastRefreshError: error,
      recentFailures: state.recentFailures + 1,
    });
  }

  private async writeBundle(dir: string, b: RenderedBundle): Promise<void> {
    await fs.writeFile(path.join(dir, 'design-system.md'), b.bundle, 'utf-8');
    await fs.writeFile(
      path.join(dir, 'manifest.json'),
      JSON.stringify(b.manifest, null, 2),
      'utf-8',
    );
    await fs.writeFile(
      path.join(dir, 'tokens.json'),
      JSON.stringify(b.tokensJson, null, 2),
      'utf-8',
    );
    await fs.writeFile(
      path.join(dir, 'components.json'),
      JSON.stringify(b.componentsJson, null, 2),
      'utf-8',
    );
    await fs.writeFile(
      path.join(dir, 'report.json'),
      JSON.stringify(b.reportJson, null, 2),
      'utf-8',
    );
    const splitDir = path.join(dir, 'split');
    await fs.mkdir(splitDir, { recursive: true });
    for (const s of b.splits) {
      await fs.writeFile(path.join(splitDir, s.filename), `# ${s.title}\n\n${s.body}`, 'utf-8');
    }
  }

  /** Read a file from /latest or /versions/<short>/. Returns null when missing. */
  async readPublic(
    location: 'latest' | { version: string },
    rel: string,
  ): Promise<{ body: Buffer; contentType: string } | null> {
    const safe = path.normalize(rel).replace(/^([./\\])+/, '');
    if (safe.includes('..')) return null;
    const base = path.resolve(
      location === 'latest'
        ? path.join(this.dataDir, LATEST)
        : path.join(this.dataDir, VERSIONS, location.version),
    );
    const full = path.resolve(base, safe);
    if (!full.startsWith(base + path.sep) && full !== base) {
      return null;
    }
    try {
      const body = await fs.readFile(full);
      return { body, contentType: contentTypeFor(safe) };
    } catch {
      return null;
    }
  }
}

function contentTypeFor(p: string): string {
  if (p.endsWith('.md')) return 'text/markdown; charset=utf-8';
  if (p.endsWith('.json')) return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}
