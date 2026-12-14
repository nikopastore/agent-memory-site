import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseVaultWithDetails } from '../ingest/markdown.js';
import type { Note } from '../types.js';
import { sha256 } from '../util/hash.js';
import { hasPossibleSecret, validateNotes } from '../validate.js';
import { projectVisibleNotes } from './privacy.js';
import { OUTPUT_MARKER } from './safety.js';

type Artifact = [relativePath: string, sha256: string];

export function publicSourceDigest(notes: Note[]): string {
  // Fingerprint public inputs and the effects of the full inventory on
  // visible links and lifecycle, not private source content.
  const { visible, visibleIds, allowed, obsolete } = projectVisibleNotes(notes, 'public');
  const inventory = visible
    .map((n) => [
      n.relPath,
      n.id,
      n.title,
      n.body,
      n.meta,
      n.updated_at,
      n.created_at,
      obsolete.has(n.id),
      n.links.map((link) => allowed.get(link) ?? null),
      n.backlinks.filter((id) => visibleIds.has(id)),
    ])
    .sort(([a], [b]) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0));
  return sha256(JSON.stringify(inventory));
}

export function snapshotArtifacts(root: string, scan = false): Artifact[] {
  const artifacts: Artifact[] = [];
  function visit(directory: string) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      const rel = path.relative(root, file).split(path.sep).join('/');
      if (rel === OUTPUT_MARKER) continue;
      if (entry.isDirectory()) {
        visit(file);
      } else if (entry.isFile()) {
        const bytes = fs.readFileSync(file);
        if (scan && (hasPossibleSecret(bytes.toString('utf8')) || hasPossibleSecret(rel))) {
          throw new Error('An output artifact contains a possible secret. Review the build locally before publishing.');
        }
        artifacts.push([rel, createHash('sha256').update(bytes).digest('hex')]);
      } else {
        throw new Error('An output artifact is not a regular file or directory.');
      }
    }
  }
  visit(root);
  return artifacts.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function readJsonFile(root: string, name: string): Record<string, unknown> {
  const file = path.join(root, name);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('Missing or invalid public build artifact.');
  }
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new Error('Unreadable public build metadata. Rebuild before publishing.');
  }
}

/**
 * Check a local compiler output immediately before publication. This detects
 * stale source and artifact drift, not malicious tampering by someone who can
 * rewrite both the build and its metadata. It does not authorize publication.
 */
export async function assertPublishable(source: string, out: string): Promise<void> {
  if (!fs.lstatSync(out, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('A fresh public build is required before publishing.');
  }
  const marker = readJsonFile(out, OUTPUT_MARKER);
  const manifest = readJsonFile(out, 'manifest.json');
  if (
    marker.mode !== 'public' ||
    manifest.mode !== 'public' ||
    marker.generator !== 'agent-memory-site' ||
    manifest.generator !== 'agent-memory-site'
  ) {
    throw new Error('Only public builds can be published. Private and redacted builds may contain sensitive material.');
  }
  const publication = marker.publication as { source_sha256?: unknown; artifacts?: unknown } | undefined;
  if (!publication || typeof publication.source_sha256 !== 'string' || !Array.isArray(publication.artifacts)) {
    throw new Error('Public build is missing its artifact inventory. Rebuild before publishing.');
  }
  const { notes, errors } = await parseVaultWithDetails(source);
  if (errors.length || validateNotes(notes).some((issue) => issue.severity === 'error')) {
    throw new Error('Source vault has validation errors. Run agent-memory validate and review its output locally.');
  }
  if (publicSourceDigest(notes) !== publication.source_sha256) {
    throw new Error('Public build is stale. Rebuild after the latest source changes.');
  }

  const actual = snapshotArtifacts(out, true);
  if (JSON.stringify(actual) !== JSON.stringify(publication.artifacts)) {
    throw new Error('Public build artifact inventory changed. Rebuild before publishing.');
  }
  const chunks = actual.find(([file]) => file === 'chunks.jsonl');
  if (!chunks || manifest.chunks_sha256 !== chunks[1]) {
    throw new Error('Missing or inconsistent chunks artifact. Rebuild before publishing.');
  }
  const lines = fs.readFileSync(path.join(out, 'chunks.jsonl'), 'utf8').split('\n').filter(Boolean);
  if (
    lines.length !== manifest.chunks ||
    lines.some((line) => {
      try {
        const chunk = JSON.parse(line);
        return chunk.visibility !== 'public' || (chunk.sensitivity !== undefined && chunk.sensitivity !== 'none');
      } catch {
        return true;
      }
    })
  ) {
    throw new Error('Public build contains a malformed or non-public chunk artifact.');
  }
}
