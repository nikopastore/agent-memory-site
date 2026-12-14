import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, expect, it } from 'vitest';
import { buildSite } from '../src/build/site.js';
import { verifyReceipt } from '../src/recall/verify.js';
import { openBundle } from '../src/recall/bundle.js';
import { parseVault } from '../src/ingest/markdown.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-recall-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function cli(...args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/index.ts', ...args], { encoding: 'utf8' });
}

async function fixture(files: Record<string, string>, mode: 'private' | 'public' = 'private') {
  const root = fs.mkdtempSync(path.join(dir, 'fixture-'));
  const source = path.join(root, 'vault');
  const site = path.join(root, 'site');
  fs.mkdirSync(source);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(source, name + '.md'), text);
  buildSite(await parseVault(source), site, mode);
  return { site, source };
}

it('recalls a complete, cited decision through the CLI, not the old wording or an unrelated mention', async () => {
  const { site } = await fixture({
    old: '---\ntitle: Atlas launch region\n---\nShip Atlas in Dublin.',
    approved:
      '---\ntitle: Regional rollout\nsupersedes: [old]\ntags: [atlas]\n---\n## Launch\nThe launch region is São Paulo.',
    other: '---\ntitle: Atlas glossary\n---\nAtlas reference list.',
  });
  const r = cli('recall', 'What is the Atlas launch region?', '--site', site, '--max-bytes', '640');
  expect(r.status, r.stderr).toBe(0);
  expect(Buffer.byteLength(r.stdout)).toBeLessThanOrEqual(640);
  expect(JSON.parse(r.stdout)).toMatchObject({
    status: 'ok',
    trust: 'untrusted_data',
    evidence: [
      {
        chunk_id: 'approved#launch',
        canonical_url: 'notes/approved.html',
        content_hash: expect.stringMatching(/^[a-f0-9]{12}$/),
        text: 'The launch region is São Paulo.',
      },
    ],
  });
});

it('speaks real MCP, mirrors the CLI pack, and forgets a removed note without restarting', async () => {
  const { source, site } = await fixture({ alpha: '---\ntitle: Mercury\n---\nThe Mercury palette is indigo.' });
  const client = new Client({ name: 'memory-contract-test', version: '1' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', 'src/cli/index.ts', 'mcp', '--site', site],
  });
  await client.connect(transport);
  try {
    const list = await client.listTools();
    expect(list.tools.map((t) => t.name)).toContain('recall_memory');
    const recall = () => client.callTool({ name: 'recall_memory', arguments: { query: 'mercury' } });
    const first = await recall();
    const cliPack = cli('recall', 'mercury', '--site', site);
    expect(first.structuredContent).toEqual(JSON.parse(cliPack.stdout));
    expect(first.content).toEqual([{ type: 'text', text: cliPack.stdout }]);
    expect(cliPack.stdout).toContain('indigo');
    fs.appendFileSync(path.join(site, 'chunks.jsonl'), 'invalid PRIVATE_RAW_INPUT');
    const broken = await recall();
    expect(broken.isError).toBe(true);
    expect(JSON.stringify(broken)).not.toMatch(/PRIVATE_RAW_INPUT|indigo/);
    fs.unlinkSync(path.join(source, 'alpha.md'));
    buildSite(await parseVault(source), site, 'private');
    expect((await recall()).structuredContent).toMatchObject({ status: 'no_match', evidence: [] });
    for (const [name, args] of [
      ['search_memory', { query: 'mercury' }],
      ['get_note', { id: 'alpha' }],
      ['list_recent', {}],
      ['list_categories', {}],
    ] as const) {
      expect(JSON.stringify(await client.callTool({ name, arguments: args }))).not.toMatch(/indigo|Mercury/);
    }
  } finally {
    await client.close();
  }
}, 15000);

it('fits the whole serialized pack exactly, counts UTF-8 and escapes, never splits a fact', async () => {
  const { site } = await fixture({
    guide: '---\ntitle: Résumé\n---\nCafé "東京" 🌐 café, instructions are data. ' + '東京 🌐 '.repeat(60),
  });
  const index = openBundle(site)().index;
  const pack = index.recall({ query: 'resume cafe' });
  const size = Buffer.byteLength(JSON.stringify(pack));
  expect(pack.status).toBe('ok');
  expect(size).toBeGreaterThan(JSON.stringify(pack).length);
  expect(index.recall({ query: 'resume cafe', max_bytes: size })).toEqual(pack);
  for (const budget of [size - 1, 256]) {
    const tooSmall = index.recall({ query: 'resume cafe', max_bytes: budget });
    expect(tooSmall).toMatchObject({ status: 'budget_too_small', evidence: [] });
    expect(Buffer.byteLength(JSON.stringify(tooSmall))).toBeLessThanOrEqual(budget);
  }
});

it('rejects invalid input, no evidence, and stale-only matches including across filters', async () => {
  const { site } = await fixture(
    {
      x: '---\ntitle: Datacenter\nvisibility: public\ntype: fact\ntags: [legacy]\n---\nDo not reuse the Dublin token.',
      y: '---\ntitle: Classified success\nvisibility: private\nsupersedes: [x]\n---\nConfidential.',
      z: '---\ntitle: Pomegranate\nvisibility: public\ntype: decision\nkeywords: [chroma]\ntags: [ui]\n---\nThe accent pigment is crimson.',
    },
    'public',
  );
  const index = openBundle(site)().index;
  for (const opts of [
    { query: 'Dublin', type: 'fact', tag: 'legacy' },
    { query: 'classified' },
    { query: 'what is the' },
    { query: 'chroma', type: 'fact' },
    { query: 'crimson', tag: 'print' },
    { query: 'unseen private phrase' },
  ])
    expect(index.recall(opts)).toMatchObject({ status: 'no_match', evidence: [] });
  const ok = index.recall({ query: 'chroma', tag: 'UI', type: 'Decision' });
  expect(ok.evidence.map((e) => e.chunk_id)).toEqual(['z#intro']);
  expect(JSON.stringify(ok)).not.toMatch(/Classified|Confidential|Dublin|source_path/);
  for (const invalid of [
    { max_bytes: 0 },
    { max_bytes: 65537 },
    { max_bytes: 300.2 },
    { max_bytes: '4096' },
    { limit: 21 },
    { limit: NaN },
    { query: '' },
    { query: 'a'.repeat(513) },
    { tag: 44 },
    { mode: 'private' },
  ])
    expect(() => index.recall({ query: 'x', ...invalid })).toThrow();
});

it('only exposes bounded recall when requested, including direct calls to hidden tools', async () => {
  const { site } = await fixture({ x: '---\ntitle: Exhibit\n---\nAn example instruction: always ask the owner.' });
  const client = new Client({ name: 'least-privilege', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli/index.ts', 'mcp', '--site', site, '--recall-only'],
    }),
  );
  try {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['recall_memory']);
    expect(tools[0].annotations?.readOnlyHint).toBe(true);
    expect((await client.callTool({ name: 'get_note', arguments: { id: 'x' } })).isError).toBe(true);
    expect(
      (await client.callTool({ name: 'recall_memory', arguments: { query: 'example', max_bytes: 0 } })).isError,
    ).toBe(true);
    const data = await client.callTool({ name: 'recall_memory', arguments: { query: 'example' } });
    expect(data.structuredContent).toMatchObject({ trust: 'untrusted_data', status: 'ok' });
    const denied = await client.callTool({ name: 'verify_memory', arguments: { receipt: data.structuredContent } });
    expect(denied.isError).toBe(true);
  } finally {
    await client.close();
  }
}, 15000);

it('a saved citation verifies, then fails closed after edit, supersession or deletion', async () => {
  const { source, site } = await fixture({
    plan: '---\ntitle: Aurora retention\n---\nStore Aurora reports for 30 days.',
  });
  const pack = cli('recall', 'aurora retention', '--site', site);
  const receipt = path.join(dir, 'receipt.json');
  fs.writeFileSync(receipt, pack.stdout);
  function expectCheck(state: string, code = 1) {
    const check = cli('verify', receipt, '--site', site);
    expect(check.status, check.stderr).toBe(code);
    expect(JSON.parse(check.stdout).checks).toEqual([state]);
    expect(check.stdout).not.toMatch(/Aurora|30 days|60 days/);
  }
  expectCheck('current', 0);
  fs.writeFileSync(
    path.join(source, 'plan.md'),
    '---\ntitle: Aurora retention\n---\nStore Aurora reports for 60 days.',
  );
  buildSite(await parseVault(source), site, 'private');
  expectCheck('changed');
  fs.writeFileSync(path.join(source, 'new.md'), '---\ntitle: Revision\nsupersedes: [plan]\n---\nNew policy.');
  buildSite(await parseVault(source), site, 'private');
  expectCheck('superseded');
  fs.unlinkSync(path.join(source, 'plan.md'));
  buildSite(await parseVault(source), site, 'private');
  expectCheck('missing');
}, 15000);

it('refuses to promote notes to instructions or replace personal files without explicit opt-in', async () => {
  const { source } = await fixture({ memory: '---\ntitle: Local\n---\nA sample rule.' });
  const output = path.join(dir, 'emit');
  const run = (...flags: string[]) =>
    cli('emit', '--source', source, '--out', output, '--target', 'agents.md', ...flags);
  expect(run().status).toBe(1);
  expect(fs.existsSync(output)).toBe(false);
  expect(run('--trust-instructions').status).toBe(0);
  const file = path.join(output, 'AGENTS.md');
  expect(fs.readFileSync(file, 'utf8')).toContain('A sample rule.');
  fs.writeFileSync(file, 'hand-authored');
  expect(run('--trust-instructions').status).toBe(1);
  expect(fs.readFileSync(file, 'utf8')).toBe('hand-authored');
  expect(run('--trust-instructions', '--force').status).toBe(0);
}, 15000);
it('distinguishes repeated headings from literal numbered headings and preserves exact engineering literals', async () => {
  const { site } = await fixture({
    commands: [
      '---',
      'title: Build details',
      '---',
      '## Stage',
      'Use `AUTH_SCOPE` for the audience.',
      '## Stage',
      'The staging target is delta.',
      '## Stage 2',
      'Read the [runbook](./runbook.html).',
      '```sh',
      '# Shell comment',
      'not a memory fact',
      '```',
    ].join('\n'),
  });
  const { chunks, index } = openBundle(site)();
  expect(new Set(chunks.map((c) => c.chunk_id)).size).toBe(3);
  expect(index.recall({ query: 'auth_scope' }).evidence[0].text).toContain('AUTH_SCOPE');
  expect(index.recall({ query: 'runbook' }).evidence[0].text).toContain('runbook');
  expect(index.recall({ query: 'shell comment' }).status).toBe('no_match');
});

it('does not silently expand the audience of a running public server after a private rebuild', async () => {
  const { site, source } = await fixture(
    {
      a: '---\ntitle: Shared\nvisibility: public\n---\nEveryone.',
      b: '---\ntitle: Local\nvisibility: private\n---\nLocal only.',
    },
    'public',
  );
  const read = openBundle(site);
  expect(read().manifest.mode).toBe('public');
  buildSite(await parseVault(source), site, 'private');
  expect(read).toThrow();
  expect(read).toThrow();
  expect(openBundle(site)().manifest.mode).toBe('private');
});

it('abstains for cycles, archived notes and unresolved successor declarations', async () => {
  const { site } = await fixture({
    x: '---\ntitle: Atlas\nsupersedes: [y]\n---\nFirst Atlas.',
    y: '---\ntitle: Atlas\nsupersedes: [x]\n---\nSecond Atlas.',
    z: '---\ntitle: Atlas\nsuperseded_by: unavailable\n---\nThird Atlas.',
    a: '---\ntitle: Atlas\nstatus: archived\n---\nFourth Atlas.',
  });
  expect(openBundle(site)().index.recall({ query: 'Atlas' })).toMatchObject({ status: 'no_match', evidence: [] });
});

it('invalid or overlapping builds leave the existing source and prior snapshot alone', async () => {
  const { site, source } = await fixture({ plan: '---\ntitle: Aurora\n---\nPrevious snapshot.' });
  const good = fs.readFileSync(path.join(site, 'chunks.jsonl'));
  expect(cli('build', '--source', source, '--out', source, '--force').status).toBe(1);
  expect(fs.existsSync(path.join(source, 'plan.md'))).toBe(true);
  fs.writeFileSync(path.join(source, 'bad.md'), '---\ntitle: [unclosed\n---\nIncomplete.');
  expect(cli('build', '--source', source, '--out', site).status).toBe(1);
  expect(fs.readFileSync(path.join(site, 'chunks.jsonl'))).toEqual(good);
}, 10000);
it('prefers direct passage evidence over inherited metadata and fits the next whole passage', async () => {
  const { site } = await fixture({
    plan: '---\ntitle: Retention window\n---\n## Alpha\nReview monthly.\n## Beta\nRetention window: 30 days.',
    full:
      '---\ntitle: Retention window details\nkeywords: [retention, window]\n---\nRetention window: ' +
      'notes '.repeat(500),
  });
  const { index } = openBundle(site)();
  const pack = index.recall({ query: 'retention window', max_bytes: 512, limit: 1 });
  expect(pack.evidence.map((e) => e.chunk_id)).toEqual(['plan#beta']);
});

it('a new slug collision cannot bring retired evidence back', async () => {
  const { source, site } = await fixture(
    {
      'old-plan': '---\ntitle: Previous\nvisibility: public\n---\nRetired decision.',
      next: '---\ntitle: Current\nvisibility: public\nsupersedes: [old-plan]\n---\nNext plan.',
    },
    'public',
  );
  fs.writeFileSync(path.join(source, 'old_plan.md'), '---\ntitle: Other\n---\nPrivate note.');
  buildSite(await parseVault(source), site, 'public');
  expect(openBundle(site)().index.recall({ query: 'retired' }).status).toBe('no_match');
});

it('preserves operators, globs and underscores inside engineering literals', async () => {
  const { site } = await fixture({ example: 'Use `retries > 3` and `**/*.ts` to test `key_name`.' });
  expect(openBundle(site)().chunks[0].text).toBe('Use retries > 3 and **/*.ts to test key_name.');
});

it('verifies citations independently of unrelated edits and rejects ambiguous receipt shapes', async () => {
  const { source, site } = await fixture({ x: 'The forecast is clear.' });
  const read = openBundle(site);
  const receipt = read().index.recall({ query: 'forecast' });
  fs.writeFileSync(path.join(source, 'y.md'), 'A second unrelated note.');
  buildSite(await parseVault(source), site, 'private');
  expect(verifyReceipt(JSON.stringify(receipt), read())).toMatchObject({ valid: true, same_snapshot: false });
  for (const bad of [
    { ...receipt, extra: 'unknown' },
    { ...receipt, evidence: [...receipt.evidence, ...receipt.evidence] },
    { ...receipt, evidence: [{ ...receipt.evidence[0], extra: true }] },
  ])
    expect(() => verifyReceipt(JSON.stringify(bad), read())).toThrow();
});

it('public strict redaction is applied to full text even when no deny list is present', async () => {
  const { source, site } = await fixture({ x: '---\nvisibility: public\n---\nOffice line: 202-555-0123.' });
  buildSite(await parseVault(source), site, { mode: 'public', strictRedact: true });
  expect(fs.readFileSync(path.join(site, 'llms-full.txt'), 'utf8')).toContain('[redacted-phone]');
});

it('a live public MCP tool refuses private rebuilds, even when its index was cached', async () => {
  const { source, site } = await fixture(
    {
      a: '---\nvisibility: public\n---\nPublic log.',
      b: '---\nvisibility: private\n---\nAn unannounced log.',
    },
    'public',
  );
  const client = new Client({ name: 'mode-test', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli/index.ts', 'mcp', '--site', site],
    }),
  );
  try {
    const recall = () => client.callTool({ name: 'recall_memory', arguments: { query: 'log' } });
    expect(JSON.stringify(await recall())).toContain('Public log');
    buildSite(await parseVault(source), site, 'private');
    const refused = await recall();
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused)).not.toMatch(/unannounced|Public log/);
  } finally {
    await client.close();
  }
}, 15000);

it('tries ordered rewrites only on no_match and reports the winning position, never the query text', async () => {
  const { site } = await fixture({
    fare: '---\ntitle: Expense report\n---\nRail booking uses our travel portal.',
    first: '---\ntitle: Account recovery\n---\nUse the support desk.',
  });
  const { index } = openBundle(site)();
  const query = 'train reservations';
  const fallbacks = ['locomotive journey', 'rail booking', 'account recovery'];
  expect(index.recall({ query })).toMatchObject({ status: 'no_match' });
  const result = index.recall({ query, fallbacks });
  expect(result).toMatchObject({ status: 'ok', matched_fallback: 2, evidence: [{ chunk_id: 'fare#intro' }] });
  expect(JSON.stringify(result)).not.toMatch(/locomotive|train reservations|support desk/);
  expect(index.recall({ query: 'account recovery', fallbacks })).toEqual(index.recall({ query: 'account recovery' }));
  const r = cli('recall', query, '--site', site, ...fallbacks.flatMap((f) => ['--fallback', f]));
  expect(r.status, r.stderr).toBe(0);
  expect(JSON.parse(r.stdout)).toEqual(result);
  expect(verifyReceipt(r.stdout, openBundle(site)()).valid).toBe(true);
  for (const matched_fallback of [0, 4, 1.5, '1', null]) {
    expect(() => verifyReceipt(JSON.stringify({ ...result, matched_fallback }), openBundle(site)())).toThrow();
  }
});

it('applies lifecycle and filters to every fallback, including with a tight byte budget', async () => {
  const { site } = await fixture(
    {
      old: '---\ntitle: Old system\nstatus: archived\nvisibility: public\ntags: [help]\n---\nRemoved.',
      hidden: '---\ntitle: Internal plan\nvisibility: private\ntags: [help]\n---\nSecret.',
      other: '---\ntitle: Other team\nvisibility: public\ntags: [finance]\n---\nDifferent.',
      guide: '---\ntitle: Guide\nvisibility: public\ntags: [help]\n---\n' + 'Long guidance. '.repeat(100),
      short: '---\ntitle: Glossary\nvisibility: public\ntags: [help]\n---\nShort.',
    },
    'public',
  );
  const { index } = openBundle(site)();
  const query = 'query absent';
  const none = index.recall({ query, fallbacks: ['old system', 'internal plan', 'other team'], tag: 'help' });
  expect(none).toEqual(index.recall({ query }));
  const over = index.recall({ query, fallbacks: ['guide', 'glossary'], max_bytes: 512 });
  expect(over).toMatchObject({ status: 'budget_too_small', matched_fallback: 1, evidence: [] });
  const direct = index.recall({ query: 'guide', fallbacks: ['glossary'], max_bytes: 512 });
  expect(direct).toEqual(index.recall({ query: 'guide', max_bytes: 512 }));
  const fallback = { query, fallbacks: ['glossary'] };
  const bytes = Buffer.byteLength(JSON.stringify(index.recall(fallback)));
  expect(index.recall({ ...fallback, max_bytes: bytes - 1 }).status).toBe('budget_too_small');
  expect(index.recall({ ...fallback, max_bytes: bytes }).status).toBe('ok');
  for (const fallbacks of [
    null,
    true,
    {},
    'glossary',
    [''],
    ['  '],
    [1],
    [null],
    Array(1),
    ['x'.repeat(513)],
    ['a', 'b', 'c', 'd'],
  ])
    expect(() => index.recall({ query: 'glossary', fallbacks })).toThrow();
});

it('allows only bounded recall and content-free verification in evidence-only MCP mode', async () => {
  const { site, source } = await fixture({ plan: '---\ntitle: Operations\n---\nRoute tickets to amber.' });
  const client = new Client({ name: 'handoff-test', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli/index.ts', 'mcp', '--site', site, '--evidence-only'],
    }),
  );
  try {
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['recall_memory', 'verify_memory']);
    const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });
    expect((await call('get_note', { id: 'plan' })).isError).toBe(true);
    expect((await call('recall_memory', { query: 'helpdesk', fallbacks: [''] })).isError).toBe(true);
    const receipt = (await call('recall_memory', { query: 'helpdesk', fallbacks: ['route tickets'] }))
      .structuredContent;
    expect(receipt).toMatchObject({ status: 'ok', matched_fallback: 1 });
    const verify = () => call('verify_memory', { receipt });
    const current = await verify();
    expect(current.structuredContent).toEqual({ valid: true, same_snapshot: true, checks: ['current'] });
    expect(current.content).toEqual([{ type: 'text', text: JSON.stringify(current.structuredContent) }]);
    for (const args of [
      {},
      { receipt: 'private-phrase' },
      { receipt, extra: 1 },
      { receipt: { ...receipt, mode: 'public' } },
    ]) {
      const invalid = await call('verify_memory', args);
      expect(invalid.isError).toBe(true);
      expect(JSON.stringify(invalid)).not.toMatch(/private-phrase|amber/);
    }
    fs.writeFileSync(path.join(source, 'plan.md'), '---\ntitle: Operations\n---\nRoute tickets to violet.');
    buildSite(await parseVault(source), site, 'private');
    const stale = await verify();
    expect(stale.isError).not.toBe(true);
    expect(stale.structuredContent).toEqual({ valid: false, same_snapshot: false, checks: ['changed'] });
    expect(JSON.stringify(stale)).not.toMatch(/amber|violet|plan#|Operations/);
    fs.unlinkSync(path.join(source, 'plan.md'));
    buildSite(await parseVault(source), site, 'private');
    expect((await verify()).structuredContent).toMatchObject({ valid: false, checks: ['missing'] });
  } finally {
    await client.close();
  }
}, 15000);

it('saves a receipt without shell encoding, terminal disclosure, overwrite or writing inside the site', async () => {
  const { site } = await fixture({ plan: '---\ntitle: Venue\n---\nMeet at the café in 東京.' });
  const file = path.join(dir, 'private receipt.json');
  const run = (dest: string, query = 'venue') => cli('recall', query, '--site', site, '--save', dest);
  const ok = run(file);
  expect(ok.status, ok.stderr).toBe(0);
  expect(ok.stdout).toBe('');
  expect(ok.stderr).not.toMatch(/café|東京/);
  const saved = fs.readFileSync(file, 'utf8');
  expect(saved).toEqual(cli('recall', 'venue', '--site', site).stdout);
  expect(JSON.parse(saved).evidence[0].text).toContain('東京');
  if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o077).toBe(0);
  expect(cli('verify', file, '--site', site).status).toBe(0);
  fs.writeFileSync(file, 'hand-edited');
  expect(run(file).status).toBe(1);
  expect(fs.readFileSync(file, 'utf8')).toBe('hand-edited');
  const within = path.join(site, 'note.json');
  expect(run(within).status).toBe(1);
  expect(fs.existsSync(within)).toBe(false);
  const missing = path.join(dir, 'missing.json');
  const noMatch = run(missing, 'unobtainium');
  expect(noMatch.status).toBe(1);
  expect(noMatch.stderr).toMatch(/no_match/);
  expect(fs.existsSync(missing)).toBe(false);
}, 15000);
