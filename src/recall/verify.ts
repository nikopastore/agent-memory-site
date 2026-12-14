import type { Bundle } from './bundle.js';
import { MAX_BYTES, MAX_FALLBACKS, MAX_RESULTS, type Pack } from './index.js';

/**
 * Verify cited passages, not the conclusion an agent drew from them. Do not
 * print note identifiers, titles or excerpts on the verification path.
 */
export function verifyReceipt(raw: string, bundle: Bundle) {
  const invalid = () => new Error('Expected a nonempty recall pack from this build mode.');
  let pack: Pack;
  try {
    pack = JSON.parse(raw);
  } catch {
    throw invalid();
  }
  if (
    Buffer.byteLength(raw) > MAX_BYTES ||
    pack?.version !== 1 ||
    pack.status !== 'ok' ||
    pack.trust !== 'untrusted_data' ||
    pack.mode !== bundle.manifest.mode ||
    typeof pack.chunks_sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(pack.chunks_sha256) ||
    (pack.matched_fallback !== undefined &&
      (!Number.isInteger(pack.matched_fallback) ||
        pack.matched_fallback < 1 ||
        pack.matched_fallback > MAX_FALLBACKS)) ||
    Object.keys(pack).some(
      (k) => !['version', 'status', 'trust', 'mode', 'chunks_sha256', 'matched_fallback', 'evidence'].includes(k),
    ) ||
    !Array.isArray(pack.evidence) ||
    !pack.evidence.length ||
    pack.evidence.length > MAX_RESULTS
  )
    throw invalid();

  const seen = new Set<string>();
  const checks = pack.evidence.map((e) => {
    if (
      !e ||
      typeof e.chunk_id !== 'string' ||
      seen.has(e.chunk_id) ||
      typeof e.title !== 'string' ||
      typeof e.text !== 'string' ||
      typeof e.canonical_url !== 'string' ||
      typeof e.content_hash !== 'string' ||
      !/^[0-9a-f]{12}$/.test(e.content_hash) ||
      (e.updated !== undefined && typeof e.updated !== 'string') ||
      Object.keys(e).some((k) => !['chunk_id', 'canonical_url', 'content_hash', 'title', 'updated', 'text'].includes(k))
    )
      throw invalid();
    seen.add(e.chunk_id);
    const c = bundle.byId.get(e.chunk_id);
    if (!c) return 'missing';
    if (bundle.obsolete.has(c.doc_id)) return 'superseded';
    if (
      c.content_hash !== e.content_hash ||
      c.text !== e.text ||
      c.canonical_url !== e.canonical_url ||
      c.title !== e.title ||
      c.updated !== e.updated
    )
      return 'changed';
    return 'current';
  });
  const same_snapshot = pack.chunks_sha256 === bundle.manifest.chunks_sha256;
  return { valid: checks.every((check) => check === 'current'), same_snapshot, checks };
}
