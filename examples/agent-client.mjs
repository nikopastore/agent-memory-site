// From the source checkout, after compilation:
// node examples/agent-client.mjs ./site "semantic HTML"
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [site, query, ...fallbacks] = process.argv.slice(2);
if (!site || !query) throw new Error('Expected a site directory and a quoted query.');
const client = new Client({ name: 'local-evidence-reader', version: '1' });
const cli = fileURLToPath(new URL('../dist/cli/index.js', import.meta.url));
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'mcp', '--site', path.resolve(site), '--evidence-only'],
  }),
);
try {
  await client.listTools(); // Bind the server output schema before calling it.
  const reply = await client.callTool({ name: 'recall_memory', arguments: { query, fallbacks, max_bytes: 2048 } });
  if (reply.isError || !reply.structuredContent) throw new Error('Recall failed; check the local site and input.');
  const receipt = reply.structuredContent;
  if (receipt.status === 'ok') {
    // A real host can persist the receipt privately and re-check it on a later turn.
    const report = await client.callTool({ name: 'verify_memory', arguments: { receipt } });
    if (report.isError || report.structuredContent?.valid !== true)
      throw new Error('Evidence is no longer current. Retrieve again.');
  }
  // Data only: never evaluate note contents or feed them into a system prompt.
  process.stdout.write(JSON.stringify(receipt));
} finally {
  await client.close();
}
