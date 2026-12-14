import fs from 'node:fs';
import path from 'node:path';
import type { BuildMode, Chunk } from '../types.js';
import { sha256, shortHash } from '../util/hash.js';
import { RecallIndex } from './index.js';

interface ManifestNote {
  id: string;
  title: string;
  path: string;
  category: string;
  updated?: string;
  obsolete?: boolean;
}

interface Manifest {
  generator: string;
  mode: BuildMode;
  count: number;
  chunks: number;
  chunks_sha256: string;
  notes: ManifestNote[];
}

export interface Bundle {
  manifest: Manifest;
  chunks: Chunk[];
  current: Chunk[];
  byId: ReadonlyMap<string, Chunk>;
  obsolete: Set<string>;
  index: RecallIndex;
}

function invalid(): never {
  throw new Error('Incomplete or inconsistent memory bundle. Run agent-memory build again with this version.');
}

function strings(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function load(manifestRaw: string, raw: string): Bundle {
  const manifest = JSON.parse(manifestRaw) as Manifest;
  if (
    manifest?.generator !== 'agent-memory-site' ||
    !['private', 'public', 'redacted'].includes(manifest.mode) ||
    !Array.isArray(manifest.notes) ||
    manifest.notes.length !== manifest.count ||
    manifest.chunks_sha256 !== sha256(raw)
  )
    invalid();

  const docs = new Map<string, ManifestNote>();
  for (const note of manifest.notes) {
    if (
      !note ||
      typeof note.id !== 'string' ||
      docs.has(note.id) ||
      typeof note.title !== 'string' ||
      typeof note.category !== 'string' ||
      note.path !== 'notes/' + note.id + '.html' ||
      (note.updated !== undefined && typeof note.updated !== 'string')
    )
      invalid();
    docs.set(note.id, note);
  }
  const chunks: Chunk[] = [];
  const byId = new Map<string, Chunk>();
  const obsolete = new Set(manifest.notes.filter((n) => n.obsolete).map((n) => n.id));
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    const c = JSON.parse(line) as Chunk;
    const note = docs.get(c?.doc_id);
    if (
      !note ||
      typeof c.chunk_id !== 'string' ||
      byId.has(c.chunk_id) ||
      !!c.obsolete !== !!note.obsolete ||
      !c.chunk_id.startsWith(c.doc_id + '#') ||
      c.title !== note.title ||
      c.canonical_url !== note.path ||
      typeof c.type !== 'string' ||
      typeof c.text !== 'string' ||
      shortHash(c.text) !== c.content_hash ||
      !strings(c.heading_path) ||
      !strings(c.tags) ||
      (c.keywords !== undefined && !strings(c.keywords)) ||
      (c.updated !== undefined && typeof c.updated !== 'string') ||
      (c.supersedes !== undefined && !strings(c.supersedes)) ||
      (manifest.mode === 'public' && c.visibility !== 'public') ||
      (manifest.mode !== 'private' && c.sensitivity !== undefined && c.sensitivity !== 'none')
    )
      invalid();
    byId.set(c.chunk_id, c);
    chunks.push(c);
    if (c.obsolete || c.superseded_by) obsolete.add(c.doc_id);
    for (const id of c.supersedes ?? []) if (id !== c.doc_id) obsolete.add(id);
  }
  if (chunks.length !== manifest.chunks) invalid();
  // Apply lifecycle BEFORE tag/type/query filters: a successor can have different tags.
  const current = chunks.filter((c) => !obsolete.has(c.doc_id));
  return {
    manifest,
    chunks,
    byId,
    current,
    obsolete,
    index: new RecallIndex(current, manifest.mode, manifest.chunks_sha256),
  };
}

/** One cached generation. Never fall back to it after a failed or partial read. */
export function openBundle(dir: string): () => Bundle {
  const paths = ['manifest.json', 'chunks.jsonl'].map((name) => path.resolve(dir, name));
  let audience: BuildMode | undefined;
  let cached: { stamp: string; bundle: Bundle } | undefined;
  function signature() {
    return paths
      .map((file) => {
        const s = fs.lstatSync(file, { bigint: true });
        if (!s.isFile()) invalid();
        return [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs].join(':');
      })
      .join('/');
  }
  return () => {
    try {
      const stamp = signature();
      if (cached?.stamp === stamp) return cached.bundle;
      const bundle = load(fs.readFileSync(paths[0], 'utf8'), fs.readFileSync(paths[1], 'utf8'));
      if (signature() !== stamp) invalid();
      // A public client must never inherit a new private build written to the same directory.
      audience ??= bundle.manifest.mode;
      if (audience !== bundle.manifest.mode) invalid();
      cached = { stamp, bundle };
      return bundle;
    } catch {
      // File paths and JSON syntax errors may contain private note text.
      cached = undefined;
      return invalid();
    }
  };
}
