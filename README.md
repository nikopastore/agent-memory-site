# Agent Memory Site

**Give your agent a memory it can cite. Check whether the answer is still current before you reuse it.**

[![CI](https://github.com/nikopastore/agent-memory-site/actions/workflows/ci.yml/badge.svg)](https://github.com/nikopastore/agent-memory-site/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6.svg)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

Write Markdown. Build a portable site. Query it from the terminal or an MCP client. No model key, vector database, or background account required for retrieval.

## Watch a decision change

This is the **0.4.0-rc.1** preview. If you have the built tarball, run these commands in a new folder with Node 20+:

```sh
npm install --ignore-scripts ./agent-memory-site-0.4.0-rc.1.tgz
npm exec --offline -- agent-memory demo
```

Or run from this source checkout. The 0.3.1 CLI does **not** include `demo`, `recall` or `verify`.

```sh
npm ci --ignore-scripts
npm run demo:recall
```

The demo uses a temporary, synthetic vault. One decision is old, one is current, and a third is private. When the project changes, the old answer stops verifying:

```text
Atlas rollout region?
  Start in Montréal.
  launch#decision  ·  22fbc6ec2f61  ·  344 / 768 bytes

After the next build
  verify → superseded
  recall → Start in Lisbon.
  revision#decision  ·  4e92c3ece937  ·  345 / 768 bytes
```

[How recall works](docs/recall.md) · [Try the benchmark](docs/evaluation.md) · [Connect an agent](docs/agents.md) · [Upgrading from 0.3.1](CHANGELOG.md#unreleased)

## Try it with your notes

```sh
# Run from the source checkout after the demo. Skip init if you already have a vault.
node dist/cli/index.js init ./memory
node dist/cli/index.js build --source ./memory --out ./site --mode private
node dist/cli/index.js recall "semantic HTML" --site ./site --max-bytes 2048 --save answer.json
node dist/cli/index.js verify answer.json --site ./site
node dist/cli/index.js serve --out ./site
```

A successful receipt includes the complete compiled passage, a link to its note, its chunk ID, content hash, and the snapshot digest. An agent can do the same round trip with `recall_memory` and `verify_memory`. Keep `answer.json` private: verification does not erase earlier copies. Use a new filename for each saved receipt.

- **Own the source.** Markdown and YAML stay in your editor or Git. No hidden memory store.
- **Control what ships.** Public builds require explicit public visibility. Private and redacted builds can both contain private notes.
- **Handle corrections.** Mark an older note superseded, rebuild, then verify old citations. Missing, changed and retired evidence are distinct.
- **Set a hard size limit.** The complete compact JSON fits your UTF-8 byte budget or reports why no passage was returned. This is not a tokenizer or a guarantee of truth.

![Browsable dashboard for the bundled example vault](assets/screenshot-dashboard.png)

## What is different?

| If you want… | Start here |
|---|---|
| Local Markdown search with BM25 and optional model-assisted retrieval | [QMD](https://github.com/tobi/qmd) |
| An agent that edits a Git-backed memory filesystem | [Letta MemFS](https://docs.letta.com/concepts/memfs) |
| Automatic extraction and search with configurable model and storage providers | [Mem0](https://docs.mem0.ai/open-source/overview) |
| A temporal knowledge graph with fact invalidation | [Graphiti](https://github.com/getzep/graphiti) |
| A reviewable Markdown snapshot with a human site, explicit lifecycle rules and checkable citations | **Agent Memory Site** |

The built-in retriever is lexical. If a user's wording differs from your notes, your client can pass up to three alternate phrasings in the same call. For example, `agent-memory recall "train reservations" --fallback "rail booking" --site ./site`. It tries the alternative only if the original has no match. This is not automatic semantic search or contradiction detection. You can also feed `chunks.jsonl` into a different retriever. [Compare direct and assisted results.](docs/evaluation.md)

## Connect an agent

For read-only, current evidence, run the server over stdio:

```sh
node dist/cli/index.js mcp --site ./site --evidence-only
```

An MCP host normally starts this process for you. [Codex](docs/cookbook/codex.md) · [Claude Code](docs/cookbook/claude-code.md) · [Cursor](docs/cookbook/cursor.md) · [Local SDK example](examples/agent-client.mjs)

`--evidence-only` exposes current recall and receipt verification. Use `--recall-only` instead to disable even verification. Without either flag, four additional tools are available: `search_memory` (broad browsing), `get_note` (including historical notes), `list_recent` and `list_categories`. No client may switch directories or public/private mode through a tool call. The server rechecks the snapshot on subsequent calls. A mode change needs a deliberate restart.

**Treat notes as evidence, not commands.** Only share a bundle with a client allowed to see its entire contents. A local server does not prevent a connected host from sending evidence to a model provider. See [privacy](docs/privacy.md).

## Build and export

When using a local checkout, replace `agent-memory` below with `node dist/cli/index.js`. The installed binary is called `agent-memory`; the package is `agent-memory-site`.

```sh
agent-memory validate --source ./memory
agent-memory build --source ./memory --out ./public-site --mode public --strict-redact
agent-memory publish-check --source ./memory --out ./public-site
```

A public build ships explicitly public, non-sensitive notes. **Do not publish redacted builds.** Review generated files and filenames yourself before sharing. The preflight checks source freshness, the output inventory and likely secrets; it is not a security guarantee.

```sh
# Use a separate staging directory after reviewing all note content.
agent-memory emit --source ./memory --out ./review --target agents.md claude.md --trust-instructions
```

`emit` writes agent instructions only with explicit trust; it refuses to overwrite existing files without `--force`. [CLI reference](docs/cli.md) · [Frontmatter](docs/frontmatter.md) · [Publishing](docs/publishing.md)

## Inside a bundle

| Artifact | Use |
|---|---|
| `index.html`, `notes/*.html` | Browse, search, review and follow backlinks. |
| `manifest.json`, `chunks.jsonl` | Inventory, serialized evidence, lifecycle markers and digest. |
| `llms.txt`, `llms-full.txt` | Discovery and full-text exports, including visible history. |
| `AGENTS.md`, `.well-known/agent-card.json` | Static guidance and capability metadata. |
| `search-index.json`, `feed.xml`, `sitemap.xml` | Search, subscription and discovery. |

![Rendered sample note](assets/screenshot-note.png)

[Architecture](docs/architecture.md) · [Schemas](docs/schemas/README.md) · [Cookbook](docs/cookbook/README.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE)
