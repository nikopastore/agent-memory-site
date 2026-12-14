import type { BuildMode, Chunk } from '../types.js';

export const MAX_QUERY = 512;
export const MAX_FALLBACKS = 3;
export const MIN_BYTES = 256;
export const MAX_BYTES = 65536;
export const DEFAULT_BYTES = 4096;
export const MAX_RESULTS = 20;
export const DEFAULT_RESULTS = 5;

interface Evidence {
  chunk_id: string;
  canonical_url: string;
  content_hash: string;
  title: string;
  updated?: string;
  text: string;
}

export type Pack = {
  version: 1;
  status: 'ok' | 'no_match' | 'budget_too_small';
  trust: 'untrusted_data';
  mode: BuildMode;
  chunks_sha256: string;
  matched_fallback?: number;
  evidence: Evidence[];
};

const stop = new Set(
  'a an and are as at be by can do does for from how i in is it me of on or our should the this to was we what when where which who why with would'.split(
    ' ',
  ),
);

function tokens(text: string): string[] {
  return (
    text
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function isQuery(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_QUERY && !!value.trim();
}

function filter(value: unknown): string | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || !value.trim() || value.length > 128) throw new Error('Invalid type or tag filter.');
  return value.trim().toLowerCase();
}

function integer(value: unknown, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw new Error('Expected an integer from ' + min + ' to ' + max + '.');
  return value;
}

interface Hit {
  chunk: Chunk;
  matches: number;
  weight: number;
}

/** Build once per generation. A term contributes once per chunk, never once per repetition. */
export class RecallIndex {
  private readonly postings = new Map<string, Map<Chunk, number>>();

  constructor(
    private readonly chunks: Chunk[],
    private readonly mode: BuildMode,
    private readonly digest: string,
  ) {
    for (const c of chunks) {
      for (const [field, weight] of [
        [c.text, 1],
        [c.heading_path.slice(1).join(' '), 3],
        [c.tags.join(' '), 4],
        [c.title, 5],
        [(c.keywords ?? []).join(' '), 6],
      ] as const) {
        for (const term of new Set(tokens(field))) {
          if (stop.has(term)) continue;
          const list = this.postings.get(term) ?? new Map<Chunk, number>();
          list.set(c, (list.get(c) ?? 0) + weight);
          this.postings.set(term, list);
        }
      }
    }
  }

  private rank(query: string, type?: string, tag?: string): Hit[] {
    const terms = [...new Set(tokens(query).filter((t) => !stop.has(t)))];
    const scores = new Map<Chunk, Hit>();
    for (const term of terms) {
      const list = this.postings.get(term);
      if (!list) continue;
      const idf = Math.log(1 + this.chunks.length / list.size);
      for (const [chunk, boost] of list) {
        if (type && chunk.type.toLowerCase() !== type) continue;
        if (tag && !chunk.tags.some((t) => t.toLowerCase() === tag)) continue;
        const hit = scores.get(chunk) ?? { chunk, matches: 0, weight: 0 };
        hit.matches++;
        hit.weight += boost * idf;
        scores.set(chunk, hit);
      }
    }
    return [...scores.values()]
      .filter((hit) => hit.matches > terms.length / 2)
      .sort(
        (a, b) =>
          b.matches - a.matches ||
          b.weight - a.weight ||
          (a.chunk.chunk_id < b.chunk.chunk_id ? -1 : a.chunk.chunk_id > b.chunk.chunk_id ? 1 : 0),
      );
  }

  recall(input: Record<string, unknown>): Pack {
    const { query, fallbacks = [] } = input;
    if (!isQuery(query)) throw new Error('Provide a nonblank query up to 512 characters.');
    if (!Array.isArray(fallbacks) || fallbacks.length > MAX_FALLBACKS || !Array.from(fallbacks).every(isQuery))
      throw new Error('Provide up to three nonblank fallback queries, each up to 512 characters.');
    if (Object.keys(input).some((k) => !['query', 'fallbacks', 'type', 'tag', 'limit', 'max_bytes'].includes(k)))
      throw new Error('Unknown recall argument.');
    const type = filter(input.type);
    const tag = filter(input.tag);
    const limit = integer(input.limit, 1, MAX_RESULTS, DEFAULT_RESULTS);
    const budget = integer(input.max_bytes, MIN_BYTES, MAX_BYTES, DEFAULT_BYTES);
    // Same snapshot, same eligibility and budget. Do not combine unrelated
    // terms or silently switch questions when the matching evidence is large.
    let ranked = this.rank(query, type, tag);
    let matched = 0;
    for (const fallback of fallbacks) {
      if (ranked.length) break;
      matched++;
      ranked = this.rank(fallback, type, tag);
    }

    const pack: Pack = {
      version: 1,
      status: ranked.length ? 'ok' : 'no_match',
      trust: 'untrusted_data',
      mode: this.mode,
      chunks_sha256: this.digest,
      ...(matched && ranked.length ? { matched_fallback: matched } : {}),
      evidence: [],
    };
    let bytes = Buffer.byteLength(JSON.stringify(pack));
    const seen = new Set<string>();
    for (const { chunk: c } of ranked) {
      if (seen.has(c.text)) continue;
      const { chunk_id, canonical_url, content_hash, title, updated, text } = c;
      const passage = { chunk_id, canonical_url, content_hash, title, updated, text };
      // Measure the full JSON, including escaping, citation fields and multibyte text.
      // Do not use the character/4 estimate or truncate a passage mid-fact.
      const cost = Buffer.byteLength(JSON.stringify(passage)) + (pack.evidence.length ? 1 : 0);
      if (bytes + cost > budget) continue;
      bytes += cost;
      pack.evidence.push(passage);
      seen.add(c.text);
      if (pack.evidence.length === limit) break;
    }
    if (ranked.length && !pack.evidence.length) pack.status = 'budget_too_small';
    return pack;
  }
}
