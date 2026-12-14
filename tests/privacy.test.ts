import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildSite } from '../src/build/site.js';
import { assertPublishable } from '../src/build/publication.js';
import { parseVault, parseVaultWithDetails } from '../src/ingest/markdown.js';
import { assertDisjointDirectories, assertSafeOutputDir } from '../src/build/safety.js';

let root: string;
let source: string;
let out: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-privacy-'));
  source = path.join(root, 'vault');
  out = path.join(root, 'site');
  fs.mkdirSync(source);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function writeNote(file: string, meta: string, text: string) {
  const target = path.join(source, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `---\n${meta}\n---\n\n${text}\n`);
}

async function build(mode: 'public' | 'private' | 'redacted' = 'public') {
  buildSite(await parseVault(source), out, mode);
}

function chunks() {
  return fs
    .readFileSync(path.join(out, 'chunks.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

describe('privacy boundary', () => {
  it('protects a home reached through a directory alias, even with --force', () => {
    const parent = path.join(root, 'users');
    const alias = path.join(root, 'alias');
    const home = path.join(parent, 'profile');
    fs.mkdirSync(home, { recursive: true });
    fs.symlinkSync(parent, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const original = process.env.USERPROFILE;
    try {
      process.env.USERPROFILE = path.join(alias, 'profile');
      for (const target of [home, path.join(alias, 'profile'), parent]) {
        expect(() => assertSafeOutputDir(target, { force: true })).toThrow(/Refusing/);
      }
      expect(() => assertSafeOutputDir(path.join(alias, 'other'))).not.toThrow();
    } finally {
      if (original === undefined) delete process.env.USERPROFILE;
      else process.env.USERPROFILE = original;
    }
  });

  it('uses only site provenance for non-private output and rejects unknown sensitivity', async () => {
    writeNote('projects/current.md', 'title: Current\nvisibility: public', 'The current policy.');
    writeNote(
      'projects/undisclosed.md',
      'title: Undisclosed\nvisibility: public\nsensitivity: unexpected',
      'Do not publish.',
    );
    for (const mode of ['public', 'redacted'] as const) {
      await build(mode);
      expect(chunks()).toHaveLength(1);
      expect(chunks()[0].source_path).toBe(chunks()[0].canonical_url);
    }
    await build('private');
    expect(chunks()[0].source_path).toBe('projects/current.md');
  });

  it('removes unavailable lifecycle IDs without revitalizing obsolete evidence', async () => {
    writeNote('prior.md', 'title: Prior\nvisibility: public\nsuperseded_by: unlisted', 'The former policy.');
    writeNote('unlisted.md', 'title: Unlisted\nvisibility: private\nsupersedes: [prior]', 'Internal policy.');
    await build();
    expect(chunks()).toHaveLength(1);
    expect(chunks()[0]).toMatchObject({ doc_id: 'prior', obsolete: true });
    expect(chunks()[0].superseded_by).toBeUndefined();
    expect(JSON.stringify(chunks())).not.toContain('unlisted');
  });

  it('scrubs a note denial term in wiki labels even after alias resolution', async () => {
    writeNote('target.md', 'title: Target\nvisibility: public', 'The target.');
    writeNote(
      'ref.md',
      'title: Reference\nvisibility: public\nredact: [example-codename]',
      'See [[Target|example-codename]].',
    );
    await build();
    for (const file of ['chunks.jsonl', 'llms-full.txt', 'search-index.json', 'notes/ref.html', 'feed.xml']) {
      expect(fs.readFileSync(path.join(out, file), 'utf8')).not.toContain('example-codename');
    }
  });

  it('does not read Markdown symlinks outside the vault', async () => {
    const outside = path.join(root, 'outside.md');
    fs.writeFileSync(outside, 'Content outside the source root');
    try {
      fs.symlinkSync(outside, path.join(source, 'link.md'), 'file');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return; // Windows without symlink privileges
      throw error;
    }
    expect(await parseVault(source)).toEqual([]);
  });

  it('retains both same-content notes after slug collisions', async () => {
    writeNote('a-b.md', 'title: First\nvisibility: public', 'Same body.');
    writeNote('a_b.md', 'title: Second\nvisibility: public', 'Same body.');
    expect(new Set((await parseVault(source)).map((note) => note.id)).size).toBe(2);
  });
});

describe('publication gate', () => {
  beforeEach(() => writeNote('project.md', 'title: Project\nvisibility: public', 'Approved public note.'));

  it('requires an intact current public build', async () => {
    await expect(assertPublishable(source, out)).rejects.toThrow();
    await build('private');
    await expect(assertPublishable(source, out)).rejects.toThrow(/public/i);
    await build('redacted');
    await expect(assertPublishable(source, out)).rejects.toThrow(/public/i);
    await build();
    await expect(assertPublishable(source, out)).resolves.toBeUndefined();
    writeNote('project.md', 'title: Project\nvisibility: private', 'Approved public note.');
    await expect(assertPublishable(source, out)).rejects.toThrow(/stale/i);
  });

  it('fails with a safe error for extra or modified output files', async () => {
    await build();
    fs.writeFileSync(path.join(out, 'unexpected.txt'), 'Unreviewed content');
    await expect(assertPublishable(source, out)).rejects.toThrow(/artifact/i);
    await build();
    fs.appendFileSync(path.join(out, 'notes/project.html'), 'Unreviewed content');
    await expect(assertPublishable(source, out)).rejects.toThrow(/artifact/i);
  });
});

describe('ingestion and output safety', () => {
  it('parses plain authored dates and rejects non-YAML frontmatter', async () => {
    writeNote('old.md', 'title: Prior\nupdated: 2024-06-01', 'Still has its real date.');
    fs.writeFileSync(path.join(source, 'unsupported.md'), '---custom\nkey: value\n---\nBody.');
    const { notes, errors } = await parseVaultWithDetails(source);
    expect(notes.map((note) => note.updated_at)).toEqual(['2024-06-01']);
    expect(errors.map((issue) => issue.file)).toEqual(['unsupported.md']);
  });

  it('refuses missing source and any source/output overlap', async () => {
    await expect(parseVault(path.join(root, 'missing'))).rejects.toThrow(/source vault/i);
    expect(() => assertDisjointDirectories(source, root)).toThrow(/overlap/i);
    expect(() => assertDisjointDirectories(source, source)).toThrow(/overlap/i);
    expect(() => assertDisjointDirectories(source, path.join(source, 'site'))).toThrow(/overlap/i);
    expect(() => assertDisjointDirectories(source, out)).not.toThrow();
  });

  it('retains an undeclared-private note reference as hidden', async () => {
    writeNote('reference.md', 'title: Reference\nvisibility: public', 'See [[Unpublished Title]].');
    writeNote('not-shared.md', 'title: Unpublished Title', 'Never exported.');
    await build();
    expect(JSON.stringify(chunks())).not.toContain('Unpublished Title');
    await expect(assertPublishable(source, out)).rejects.toThrow(/validation errors/i);
  });
});

describe('publication lifecycle', () => {
  it('invalidates stale public bundles when hidden replacements change visible lifecycle', async () => {
    writeNote('current.md', 'title: Current\nvisibility: public', 'The current note.');
    await build();
    writeNote('replacement.md', 'title: Replacement\nvisibility: private\nsupersedes: [current]', 'Internal.');
    await expect(assertPublishable(source, out)).rejects.toThrow(/stale/i);
  });

  it('invalidates a public build when an output file goes missing', async () => {
    writeNote('project.md', 'title: Project\nvisibility: public', 'Nothing sensitive.');
    await build();
    fs.unlinkSync(path.join(out, 'llms-full.txt'));
    await expect(assertPublishable(source, out)).rejects.toThrow(/artifact/i);
  });
});

describe('artifact privacy edge cases', () => {
  it('does not publish output symlinks', async () => {
    writeNote('safe.md', 'title: Safe\nvisibility: public', 'Ordinary public material.');
    await build();
    try {
      fs.symlinkSync(path.join(out, 'llms.txt'), path.join(out, 'extra.txt'), 'file');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return;
      throw error;
    }
    await expect(assertPublishable(source, out)).rejects.toThrow(/artifact/i);
  });

  it('checks secrets outside JSON outputs without echoing the inspected data', async () => {
    writeNote('safe.md', 'title: Safe\nvisibility: public', 'Ordinary public material.');
    await build();
    const synthetic = 'sk-' + 'x'.repeat(28);
    fs.appendFileSync(path.join(out, 'llms-full.txt'), synthetic);
    try {
      await assertPublishable(source, out);
      expect.fail('expected publish-check to block a flagged artifact');
    } catch (error) {
      expect((error as Error).message).toMatch(/possible secret/i);
      expect((error as Error).message).not.toContain(synthetic);
    }
  });

  it('disallows crawl indexing advice for private and redacted builds', async () => {
    writeNote('safe.md', 'title: Safe\nvisibility: public', 'Ordinary public material.');
    for (const mode of ['private', 'redacted', 'public'] as const) {
      await build(mode);
      expect(fs.readFileSync(path.join(out, 'robots.txt'), 'utf8')).toContain(
        mode === 'public' ? 'Allow: /' : 'Disallow: /',
      );
    }
  });
});

it('rejects malformed metadata without losing other notes', async () => {
  writeNote('bad.md', 'title: Bad\ntags: [{ nested: value }]', 'Invalid metadata.');
  writeNote('good.md', 'title: Good', 'Valid note.');
  const { notes, errors } = await parseVaultWithDetails(source);
  expect(notes.map((note) => note.id)).toEqual(['good']);
  expect(errors.map((issue) => issue.file)).toEqual(['bad.md']);
});
it('declines malformed privacy classifications instead of emitting out-of-schema fields', async () => {
  writeNote('bad-visibility.md', 'visibility: people', 'Check classification.');
  writeNote('bad-sensitivity.md', 'sensitivity: unknown', 'Check sensitivity.');
  const { notes, errors } = await parseVaultWithDetails(source);
  expect(notes).toHaveLength(0);
  expect(errors).toHaveLength(2);
});

it('a marker filename alone is not authority to overwrite a nonempty directory', async () => {
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, '.agent-memory-output'), 'not a compiler marker');
  fs.writeFileSync(path.join(out, 'keep.md'), 'Do not erase.');
  await expect(build('private')).rejects.toThrow();
  expect(fs.readFileSync(path.join(out, 'keep.md'), 'utf8')).toBe('Do not erase.');
});
