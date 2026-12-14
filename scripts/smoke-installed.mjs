// Usage: node scripts/smoke-installed.mjs ./agent-memory-site-0.4.0-rc.1.tgz
// Exercise the consumer installation, not the repository's compiled CLI.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const input = process.argv[2];
if (!input) throw new Error('Usage: node scripts/smoke-installed.mjs <local-tarball.tgz>');
const tarball = path.resolve(input);
assert.ok(fs.statSync(tarball).isFile(), 'Expected a local npm tarball.');
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const windows = process.platform === 'win32';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-installed-'));
const vault = path.join(root, 'test vault');
const site = path.join(root, 'public site');
const receipt = path.join(root, 'receipt.json');
const binDir = path.join(root, 'node_modules', '.bin');
const cli = windows
  ? [process.execPath, path.join(root, 'node_modules', pkg.name, pkg.bin['agent-memory'])]
  : [path.join(binDir, 'agent-memory')];

function npmCommand() {
  // Invoking npm.cmd via a shell would make filesystem paths shell syntax.
  // On Windows use Node's npm CLI directly, including custom npm placements.
  if (!windows) return ['npm'];
  const cliPath = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    ...(process.env.PATH || '')
      .split(path.delimiter)
      .filter(Boolean)
      .map((entry) => path.join(entry.replace(/^"|"$/g, ''), 'node_modules', 'npm', 'bin', 'npm-cli.js')),
  ].find((candidate) => candidate && path.basename(candidate) === 'npm-cli.js' && fs.existsSync(candidate));
  assert.ok(cliPath, 'Could not locate npm-cli.js; run this test with a standard Node/npm installation.');
  return [process.execPath, cliPath];
}

function run(command, args, label, expectedStatus = 0, timeout = 30000) {
  const proc = spawnSync(command[0], [...command.slice(1), ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  });
  if (proc.error) throw new Error(label + ' failed to run', { cause: proc.error });
  assert.equal(proc.status, expectedStatus, [label + ' failed.', proc.stderr, proc.stdout].filter(Boolean).join('\n'));
  return proc.stdout;
}

function writeNote(id, title, visibility, body, metadata = '') {
  fs.writeFileSync(
    path.join(vault, id + '.md'),
    [
      '---',
      'title: ' + title,
      'visibility: ' + visibility,
      'type: decision',
      'updated: 2026-04-01',
      metadata,
      '---',
      '',
      body,
      '',
    ].join('\n'),
  );
}

function build() {
  run(cli, ['build', '--source', vault, '--out', site, '--mode', 'public'], 'Build public fixture');
  assert.match(
    run(cli, ['publish-check', '--source', vault, '--out', site], 'Run publication preflight'),
    /Publish check passed\./,
  );
}

const query = 'nonexistent phrase';
const fallback = 'Atlas rollout region';
function verify(expectedStatus, expectedCheck) {
  const report = JSON.parse(run(cli, ['verify', receipt, '--site', site], 'Verify installed receipt', expectedStatus));
  assert.equal(report.valid, expectedStatus === 0);
  assert.deepEqual(report.checks, [expectedCheck]);
  return report;
}

const client = new Client({ name: 'installed-smoke', version: '1.0.0' });
try {
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'agent-memory-installed-smoke', version: '1.0.0', private: true }),
  );
  run(
    npmCommand(),
    ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', tarball],
    'Install package tarball',
    0,
    120000,
  );
  if (windows) assert.ok(fs.statSync(path.join(binDir, 'agent-memory.cmd')).isFile(), 'Missing Windows bin shim.');
  assert.equal(run(cli, ['--version'], 'Read installed CLI version').trim(), pkg.version);

  const demo = run(cli, ['demo'], 'Run the packaged, temporary demonstration');
  assert.match(demo, /Montréal/);
  assert.match(demo, /superseded/);
  assert.match(demo, /Lisbon/);
  fs.mkdirSync(vault);
  writeNote('launch', 'Atlas rollout region', 'public', 'Launch Atlas in Dublin.');
  writeNote('private', 'Internal alternative', 'private', 'The unpublished region is Redwoodsecret.');
  build();
  assert.doesNotMatch(fs.readFileSync(path.join(site, 'chunks.jsonl'), 'utf8'), /Redwoodsecret|Internal alternative/);

  const raw = run(
    cli,
    ['recall', query, '--fallback', fallback, '--site', site, '--max-bytes', '768'],
    'Recall first installed citation via fallback',
  );
  const first = JSON.parse(raw);
  assert.equal(first.status, 'ok');
  assert.equal(first.mode, 'public');
  assert.equal(first.matched_fallback, 1);
  assert.deepEqual(
    first.evidence.map((hit) => hit.chunk_id),
    ['launch#intro'],
  );
  assert.match(first.evidence[0].text, /Dublin/);
  assert.ok(Buffer.byteLength(raw) <= 768);
  const savedOutput = run(
    cli,
    ['recall', query, '--fallback', fallback, '--site', site, '--max-bytes', '768', '--save', receipt],
    'Save a private, UTF-8 receipt',
  );
  assert.equal(savedOutput, '');
  assert.equal(fs.readFileSync(receipt, 'utf8'), raw);
  const validReceipt = verify(0, 'current');

  await client.connect(
    new StdioClientTransport({
      command: cli[0],
      args: [...cli.slice(1), 'mcp', '--site', site, '--evidence-only'],
      cwd: root,
      stderr: 'inherit',
    }),
  );
  assert.deepEqual(
    (await client.listTools()).tools.map((tool) => tool.name),
    ['recall_memory', 'verify_memory'],
  );
  async function recallMcp(q, fallbacks = []) {
    const result = await client.callTool({ name: 'recall_memory', arguments: { query: q, fallbacks, max_bytes: 768 } });
    assert.notEqual(result.isError, true, 'Installed MCP recall must succeed.');
    return result.structuredContent;
  }
  async function verifyMcp(pack) {
    const result = await client.callTool({ name: 'verify_memory', arguments: { receipt: pack } });
    assert.notEqual(result.isError, true, 'Installed MCP receipt check must return a verdict.');
    return result.structuredContent;
  }
  assert.deepEqual(await recallMcp(query, [fallback]), first);
  assert.deepEqual(await verifyMcp(first), validReceipt);
  assert.equal((await recallMcp('Redwoodsecret')).status, 'no_match');

  writeNote('revision', 'Atlas rollout region', 'public', 'Launch Atlas in Lisbon.', 'supersedes: [launch]');
  build();
  const refreshed = await recallMcp(query, [fallback]);
  assert.equal(refreshed.status, 'ok');
  assert.notEqual(refreshed.chunks_sha256, first.chunks_sha256);
  assert.deepEqual(
    refreshed.evidence.map((hit) => hit.chunk_id),
    ['revision#intro'],
  );
  assert.match(refreshed.evidence[0].text, /Lisbon/);
  assert.doesNotMatch(JSON.stringify(refreshed), /Dublin|Redwoodsecret/);
  assert.equal(refreshed.matched_fallback, 1);
  assert.deepEqual(await verifyMcp(first), verify(1, 'superseded'));
  console.log('Installed CLI and live MCP smoke test passed.');
} finally {
  try {
    await client.close();
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}
