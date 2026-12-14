import type { Chunk } from '../types.js';

// Preserve the broad substring search API for browsing and baseline comparisons.
interface ScoreOpts {
  query: string;
  type?: string;
  tag?: string;
  limit?: number;
}

export function searchChunks(chunks: Chunk[], opts: ScoreOpts): Chunk[] {
  const query = (opts.query || '').trim().toLowerCase();
  const terms = query ? query.split(/\s+/).filter(Boolean) : [];
  const tagLower = opts.tag ? opts.tag.toLowerCase() : null;
  const typeLower = opts.type ? opts.type.toLowerCase() : null;

  const ranked = chunks
    .filter((c) => (typeLower ? String(c.type || '').toLowerCase() === typeLower : true))
    .filter((c) => (tagLower ? (c.tags || []).some((t) => String(t).toLowerCase() === tagLower) : true))
    .map((c) => {
      let s = 0;
      const hay = (
        (c.title || '') +
        ' ' +
        (c.heading_path || []).join(' ') +
        ' ' +
        (c.tags || []).join(' ') +
        ' ' +
        (c.text || '')
      ).toLowerCase();
      for (const t of terms) {
        if (!t) continue;
        if ((c.title || '').toLowerCase().includes(t)) s += 10;
        if ((c.tags || []).some((x) => String(x).toLowerCase().includes(t))) s += 5;
        const idx = hay.indexOf(t);
        if (idx >= 0) s += 1 + Math.max(0, 5 - Math.floor(idx / 100));
      }
      return { chunk: c, score: s };
    })
    .filter((x) => (terms.length ? x.score > 0 : true))
    .sort((a, b) => b.score - a.score);

  const limit = Math.max(1, Math.min(50, opts.limit || 10));
  return ranked.slice(0, limit).map((r) => r.chunk);
}
