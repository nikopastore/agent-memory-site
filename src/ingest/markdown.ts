import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { Marked } from 'marked';
import type { MemoryMeta, Note } from '../types.js';
import { sha256 } from '../util/hash.js';
import { normalizePath } from '../util/path.js';

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'note'
  );
}

export function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : d.isFile() && /\.(md|qmd)$/i.test(d.name) ? [p] : [];
  });
}

/**
 * Extract wiki-link targets. Handles:
 *   [[Foo]]              → "Foo"
 *   [[Foo#Heading]]      → "Foo"
 *   [[Foo^block]]        → "Foo"
 *   [[Foo|alias]]        → "Foo"
 *   [[Foo#H|alias]]      → "Foo"
 */
export function extractWikiLinks(body: string): string[] {
  return [...body.matchAll(/\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|[^\]]+)?\]\]/g)].map((m) => m[1].trim());
}

function escapeRawHtml(body: string): string {
  // Escape angle brackets so embedded <script>/<img> render as visible text
  // after marked processes the result. Other HTML special chars are handled
  // by marked itself.
  return body.replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
}

const SAFE_LINK_SCHEME = /^(?:https?:|mailto:|tel:|#|\/|\.\/|\.\.\/)/i;
const SAFE_IMAGE_SCHEME = /^(?:https?:|\/|\.\/|\.\.\/|data:image\/(?:png|jpe?g|gif|webp|svg\+xml);)/i;

function attrEscape(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

function makeMarked(): Marked {
  const m = new Marked({ async: true, gfm: true });
  m.use({
    renderer: {
      link(token: { href: string; title?: string | null; text: string; tokens?: unknown }) {
        const href = token.href || '';
        const safe = SAFE_LINK_SCHEME.test(href) || /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.html(?:[?#].*)?$/i.test(href);
        const cleaned = safe ? href : '#blocked';
        const t = token.title ? ` title="${attrEscape(token.title)}"` : '';
        const extra = safe ? '' : ' data-blocked="unsafe-scheme"';
        return `<a href="${attrEscape(cleaned)}"${t}${extra}>${token.text}</a>`;
      },
      image(token: { href: string; title?: string | null; text: string }) {
        const href = token.href || '';
        if (!SAFE_IMAGE_SCHEME.test(href)) {
          return `<span class="blocked-image">[image blocked: ${attrEscape(token.text || '')}]</span>`;
        }
        const t = token.title ? ` title="${attrEscape(token.title)}"` : '';
        return `<img src="${attrEscape(href)}" alt="${attrEscape(token.text || '')}"${t}>`;
      },
    },
  });
  return m;
}

const marked = makeMarked();

// Wiki-link sentinels. Plain ASCII that survives both escapeRawHtml and marked.
// Resolved by buildSite once the privacy-filtered visible set is known.
export const WIKI_OPEN = '@@WIKI@@';
export const WIKI_CLOSE = '@@/WIKI@@';

function b64encode(s: string): string {
  return Buffer.from(s, 'utf8').toString('base64').replace(/=+$/, '');
}

function b64decode(s: string): string {
  return Buffer.from(s + '==='.slice((s.length + 3) % 4), 'base64').toString('utf8');
}

export function tokenizeWikiLinks(body: string): string {
  return body.replace(
    /\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|([^\]]+))?\]\]/g,
    (_full, target, label) => {
      const slug = slugify(String(target).trim());
      const labelText = label ? String(label).trim() : String(target).trim();
      return `${WIKI_OPEN}${slug}::${b64encode(labelText)}${WIKI_CLOSE}`;
    },
  );
}

/**
 * Resolve wiki-link sentinels using only the allowed (visible) slug set.
 * Unresolved links collapse to `[redacted-link]` — this is what prevents
 * private note titles leaking through public builds.
 */
export function resolveWikiTokens(html: string, allowed: Map<string, string>): string {
  const re = new RegExp(`${WIKI_OPEN}([a-z0-9-]+)::([A-Za-z0-9+/]*)${WIKI_CLOSE}`, 'g');
  return html.replace(re, (_m, slug: string, b64: string) => {
    const label = b64decode(b64);
    const safeLabel = attrEscape(label);
    const href = allowed.get(slug);
    if (href) return `<a class="wiki-link" href="${attrEscape(href)}">${safeLabel}</a>`;
    return `<span class="redacted-link" title="Linked note not visible in this build mode.">[redacted-link]</span>`;
  });
}

/**
 * Plain-text variant of `resolveWikiTokens`. Used for `text`, search-index
 * body, descriptions, llms-full.txt — anywhere a string (not HTML) is emitted.
 */
export function resolveWikiTokensText(text: string, allowed: Map<string, string>): string {
  const re = new RegExp(`${WIKI_OPEN}([a-z0-9-]+)::([A-Za-z0-9+/]*)${WIKI_CLOSE}`, 'g');
  return text.replace(re, (_m, slug: string, b64: string) => {
    const label = b64decode(b64);
    return allowed.has(slug) ? label : '[redacted-link]';
  });
}

/** Strip wiki sentinels entirely (no replacement). Useful for the raw `body` we store. */
export function stripWikiTokens(s: string): string {
  const re = new RegExp(`${WIKI_OPEN}([a-z0-9-]+)::([A-Za-z0-9+/]*)${WIKI_CLOSE}`, 'g');
  return s.replace(re, (_m, _slug: string, b64: string) => b64decode(b64));
}

/**
 * Frontmatter is data, never a language-dispatched template. Keep YAML
 * timestamps as strings so plain dates survive exactly as authored.
 */
function parseFrontmatter(raw: string): { data: MemoryMeta; content: string } {
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (!/^---(?:[ \t]|[A-Za-z]|$)/.test(lines[0])) return { data: {}, content: raw };
  if (!/^---\s*$/.test(lines[0])) throw new Error('only plain YAML frontmatter is supported');
  const end = lines.findIndex((line, i) => i > 0 && /^---\s*$/.test(line));
  if (end < 0) throw new Error('frontmatter has no closing delimiter');
  const value = yaml.load(lines.slice(1, end).join('\n'), { schema: yaml.JSON_SCHEMA });
  if (value != null && (typeof value !== 'object' || Array.isArray(value))) {
    throw new Error('frontmatter must be a mapping');
  }
  // Bound alias expansion before metadata is traversed by redaction or hashing.
  const pending: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  let fields = 0;
  while (pending.length) {
    const item = pending.pop()!;
    if (++fields > 10_000 || item.depth > 64) throw new Error('frontmatter is too deeply nested or complex');
    if (item.value !== null && typeof item.value === 'object') {
      for (const [key, child] of Object.entries(item.value)) {
        if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('invalid frontmatter key');
        pending.push({ value: child, depth: item.depth + 1 });
      }
    }
  }
  const data = (value ?? {}) as MemoryMeta;
  const scalarFields = ['title', 'type', 'status', 'visibility', 'sensitivity', 'superseded_by'] as const;
  for (const field of scalarFields) {
    if (data[field] !== undefined && typeof data[field] !== 'string') {
      throw new Error('frontmatter ' + field + ' must be a string');
    }
  }
  if (data.visibility !== undefined && !['public', 'team', 'private'].includes(data.visibility))
    throw new Error('frontmatter visibility must be public, team, or private');
  if (data.sensitivity !== undefined && !['none', 'personal', 'credential', 'medical', 'financial'].includes(data.sensitivity))
    throw new Error('frontmatter sensitivity must be none, personal, credential, medical, or financial');
  const listFields = ['tags', 'keywords', 'related', 'supersedes', 'redact'] as const;
  for (const field of listFields) {
    const entries = data[field];
    if (entries !== undefined && (!Array.isArray(entries) || entries.some((entry) => typeof entry !== 'string'))) {
      throw new Error('frontmatter ' + field + ' must be a list of strings');
    }
  }
  return { data, content: lines.slice(end + 1).join('\n') };
}

function authoredDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const iso = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/;
  if (!iso.test(value)) return undefined;
  const date = new Date(value);
  const calendarDate = new Date(value.slice(0, 10));
  if (isNaN(date.valueOf()) || isNaN(calendarDate.valueOf()) || !calendarDate.toISOString().startsWith(value.slice(0, 10))) return undefined;
  return value.length === 10 ? value : date.toISOString();
}

export interface ParseError {
  file: string;
  reason: string;
}

export interface ParseOutcome {
  notes: Note[];
  errors: ParseError[];
}

/**
 * Parse a vault with full error detail. One bad note no longer kills the
 * whole run — it's recorded in `errors` and skipped. Use this from validate /
 * build so users see EVERY issue in one pass.
 */
export async function parseVaultWithDetails(source: string): Promise<ParseOutcome> {
  if (!fs.lstatSync(source, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('Source vault must be an existing, non-symlink directory.');
  }
  const files = walk(source).sort();
  const errors: ParseError[] = [];
  const results = await Promise.all(
    files.map(async (f): Promise<Note | null> => {
      const relRaw = path.relative(source, f);
      const rel = normalizePath(relRaw);
      let raw: string;
      try {
        raw = await fs.promises.readFile(f, 'utf8');
      } catch (err) {
        errors.push({ file: rel, reason: `read failed: ${(err as Error).message}` });
        return null;
      }
      let parsed: ReturnType<typeof parseFrontmatter>;
      try {
        parsed = parseFrontmatter(raw);
      } catch (err) {
        // Trim YAML's multi-line traceback to the first line — it's much more readable.
        const firstLine = (err as Error).message.split('\n')[0];
        errors.push({ file: rel, reason: `frontmatter parse failed: ${firstLine}` });
        return null;
      }
      const category = rel.includes('/') ? slugify(rel.split('/')[0]) : 'root';
      const fallbackTitle = path.basename(f).replace(/\.(md|qmd)$/i, '');
      const title = String(parsed.data?.title ?? fallbackTitle);
      const slug = slugify(rel.replace(/\.(md|qmd)$/i, ''));
      const rawBody = parsed.content.trim();
      // Tokenize ONCE on the raw body. Both the HTML pipeline and the text
      // pipeline use the tokenized form so that downstream artifacts (chunks,
      // search-index, llms-full, description meta) never embed the literal
      // wiki-link target name. buildSite resolves sentinels later, using only
      // the privacy-filtered visible set.
      const body = tokenizeWikiLinks(rawBody);
      const html = (await marked.parse(tokenizeWikiLinks(escapeRawHtml(rawBody)))) as string;
      const text = body
        .replace(/```[\s\S]*?```/g, ' ')
        // Strip markdown punctuation but preserve dashes (otherwise wiki-link
        // sentinel slugs get mangled before buildSite can resolve them).
        .replace(/^[-*]\s+/gm, ' ') // list bullets at start of line
        .replace(/[#>*_`[\]()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      let stat: fs.Stats | undefined;
      try {
        stat = await fs.promises.stat(f);
      } catch {
        // ignore — stat is optional
      }
      const metaCreated = authoredDate(parsed.data.created_at);
      const metaUpdated = authoredDate(parsed.data.updated);
      const metaDate = authoredDate(parsed.data.date);
      return {
        id: slug,
        sourcePath: f,
        relPath: rel,
        slug,
        category,
        title,
        body,
        html,
        text,
        meta: parsed.data || {},
        // Extract wiki links from the RAW body (the tokenized body no longer
        // has [[...]] syntax). content_hash also tracks the raw body so
        // sentinels don't churn the hash.
        links: extractWikiLinks(rawBody).map(slugify),
        backlinks: [],
        content_hash: sha256(rawBody).slice(0, 16),
        created_at: metaCreated || (stat ? stat.birthtime.toISOString() : undefined),
        updated_at: metaUpdated || metaDate || (stat ? stat.mtime.toISOString() : undefined),
      };
    }),
  );
  const notes = results.filter((r): r is Note => r !== null);

  // Reserve all base slugs and break collisions by relative path, not mutable note content.
  const slugCounts = new Map<string, number>();
  for (const n of notes) slugCounts.set(n.slug, (slugCounts.get(n.slug) || 0) + 1);
  const reserved = new Set(slugCounts.keys());
  for (const n of notes) {
    if ((slugCounts.get(n.slug) || 0) > 1) {
      const base = n.slug + '-' + sha256(n.relPath).slice(0, 12);
      let id = base;
      for (let attempt = 2; reserved.has(id); attempt++) id = base + '-' + attempt;
      n.slug = id;
      n.id = id;
      reserved.add(id);
    }
  }

  // Backlinks (by slug id, then by slugified title).
  const byId = new Map(notes.map((n) => [n.id, n]));
  const byTitle = new Map(notes.map((n) => [slugify(n.title), n]));
  for (const n of notes) {
    for (const l of n.links) {
      const target = byId.get(l) || byTitle.get(l);
      if (target && target.id !== n.id) target.backlinks.push(n.id);
    }
  }

  return { notes, errors };
}

/**
 * Back-compat shim. Logs any per-file parse errors to stderr (so build/serve
 * users see them) and returns just the successfully parsed notes.
 *
 * Prefer `parseVaultWithDetails` if you need to surface errors structurally
 * (e.g. in `validate --json`).
 */
export async function parseVault(source: string): Promise<Note[]> {
  const outcome = await parseVaultWithDetails(source);
  for (const e of outcome.errors) {
    process.stderr.write(`⚠ Skipped ${e.file}: ${e.reason}\n`);
  }
  return outcome.notes;
}

/**
 * Legacy helper kept for back-compat with tests. Prefer tokenize/resolveWikiTokens
 * inside the build pipeline (which is privacy-aware).
 */
export function wikiToMarkdown(body: string): string {
  return body
    .replace(/\[\[([^\]|#^]+)(?:[#^][^\]|]*)?\|([^\]]+)\]\]/g, (_, target, label) => `[${label}](${slugify(target)}.html)`)
    .replace(/\[\[([^\]|#^]+)(?:[#^][^\]|]*)?\]\]/g, (_, x) => `[${x}](${slugify(x)}.html)`);
}
