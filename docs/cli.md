# CLI Reference

Agent Memory Site exposes the `agent-memory` command after the TypeScript project is built or the package is installed globally.

## Commands

### `agent-memory demo`

Run a local, synthetic correction scenario with a temporary vault. It builds, retrieves, replaces a decision and verifies that the earlier receipt was superseded. No model, account or existing vault is needed.

### `agent-memory init [dir]`

Create a starter vault with recommended folders and a `MEMORY.md` summary.

```bash
agent-memory init ./memory
```

### `agent-memory new <type> <title>`

Create a note with safe default frontmatter.

```bash
agent-memory new project "Launch Plan" --source ./memory
agent-memory new decision "Use semantic HTML exports" --source ./memory
```

### `agent-memory validate`

Parse the vault and print warnings for missing metadata, likely credentials, oversized notes, and broken wiki links.

```bash
agent-memory validate --source ./memory
```

### `agent-memory build`

Build static HTML and retrieval artifacts.

```bash
agent-memory build --source ./memory --out ./site --mode private
```

Modes:

- `private`: include all parsed notes.
- `public`: exclude private/team notes and sensitive notes.
- `redacted`: include notes and apply best-effort redaction.

### `agent-memory serve`

Serve a generated site locally.

```bash
agent-memory serve --out ./site --port 4321
```

### `agent-memory recall` and `verify`

```sh
agent-memory recall "Atlas rollout" --fallback "Atlas launch" --site ./site --type decision --tag launch --limit 3 --max-bytes 2048 --save receipt.json
agent-memory verify receipt.json --site ./site
```

Both are local JSON commands. `--fallback` is repeatable up to three times; alternatives run only on no match. Use `--save` for a successful receipt in a new file outside the site, or omit it for stdout. Verify only a successful nonempty pack. A stale or invalid receipt exits nonzero. [Bounds, lifecycle and verification semantics](recall.md).

### `agent-memory mcp`

```sh
agent-memory mcp --site ./site --evidence-only
```

The process waits for a stdio MCP client. Choose `--evidence-only` for recall and verification or `--recall-only` for recall alone. Omit both to enable browsing and access to visible history. A prior 0.3.x bundle must be rebuilt. See [agent integration](agents.md).

### `agent-memory publish-check`

```sh
agent-memory build --mode public --source ./memory --out ./public-site
agent-memory publish-check --source ./memory --out ./public-site
```

A local, pre-publication check only. It never uploads output and does not replace human review. The generated marker and all artifacts must be present, the source projection must match and validation must pass. Always start with a successful build. If parsing fails the CLI refuses partial output; correct the source and rebuild.

### `agent-memory emit`

```sh
agent-memory emit --source ./memory --mode public --out ./preview --target llms.txt llms-full.txt
agent-memory emit --source ./trusted-memory --mode private --out ./review --target agents.md claude.md --trust-instructions
```

This is a separate export, not a query. `emit` honors the selected visibility projection and skips retired notes. It defaults to private mode. Review all source content before writing agent-context files (including rules, Copilot and Aider targets), which now require `--trust-instructions`. Use a separate staging directory. The command checks all targets before writing and refuses existing files unless `--force` is specified. Do not use `--force` on hand-maintained agent files.

### `agent-memory stats`

Shows source counts, tag coverage, category totals and approximate broken-link counts. Run `validate` for detailed diagnostics.
