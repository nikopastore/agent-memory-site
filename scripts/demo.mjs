// One local end-to-end story; the example vault is synthetic and temporary.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-receipt-'));
const cli = fileURLToPath(new URL('../dist/cli/index.js', import.meta.url));
function run(...args) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
  if (r.error) throw r.error;
  assert.equal(r.status, args[0] === 'verify' ? 1 : 0, r.stderr);
  return r.stdout;
}
function decision(file, title, body, metadata) {
  fs.writeFileSync(
    path.join(root, 'vault', file + '.md'),
    ['---', 'title: ' + title, 'type: decision', 'date: 2026-05-01', ...metadata, '---', '## Decision', body].join(
      '\n',
    ),
  );
}
function build() {
  run('build', '--source', 'vault', '--out', 'site', '--mode', 'public');
  run('publish-check', '--source', 'vault', '--out', 'site');
}
function recall() {
  const json = run('recall', 'Atlas rollout region', '--site', 'site', '--max-bytes', '768');
  const { evidence } = JSON.parse(json);
  assert.equal(evidence.length, 1);
  assert.ok(Buffer.byteLength(json) <= 768);
  const e = evidence[0];
  console.log('  ' + e.text);
  console.log('  ' + e.chunk_id + '  ·  ' + e.content_hash + '  ·  ' + Buffer.byteLength(json) + ' / 768 bytes');
  return json;
}
try {
  fs.mkdirSync(path.join(root, 'vault'));
  decision('draft', 'Atlas rollout region', 'Start in Dublin.', ['visibility: public']);
  decision('launch', 'Atlas rollout region', 'Start in Montréal.', ['visibility: public', 'supersedes: [draft]']);
  decision('private', 'Atlas rollout region', 'Unannounced candidate: Oslo.', ['visibility: private']);
  build();
  console.log('1  Three notes: an old decision, its replacement and a private candidate.');
  console.log('   Which Atlas decision can a public agent cite?');
  const receipt = recall();
  assert.ok(receipt.includes('Montréal') && !/Dublin|Oslo/.test(receipt));
  assert.ok(!fs.readFileSync(path.join(root, 'site/chunks.jsonl'), 'utf8').includes('Oslo'));
  fs.writeFileSync(path.join(root, 'previous.json'), receipt);
  decision('revision', 'Atlas rollout region', 'Start in Lisbon.', ['visibility: public', 'supersedes: [launch]']);
  build();
  const previous = JSON.parse(run('verify', 'previous.json', '--site', 'site'));
  assert.deepEqual(previous.checks, ['superseded']);
  console.log('\n2  A new decision lands. Can we reuse the saved answer?');
  console.log('   No. Previous citation: ' + previous.checks[0] + '.');
  console.log('\n3  Recall again from the rebuilt site.');
  assert.ok(recall().includes('Lisbon'));
  console.log('\nNo model API, database, or private vault used.');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
