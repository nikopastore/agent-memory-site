# Codex over stdio

First build the local source and the site as shown in the [agent guide](../agents.md). Use absolute paths. For example:

```sh
codex mcp add agent-memory -- node /absolute/repo/dist/cli/index.js mcp --site /absolute/site --recall-only
codex mcp list
```

Ask the agent to call `recall_memory` for one concrete question and cite a chunk ID and content hash. Attaching a server is different from loading every vault file into the prompt. The [Codex MCP configuration reference](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) covers command syntax and scope.

For project instructions rather than retrieval, export only trusted notes to a staging directory with `emit --target agents.md --trust-instructions`. Review and merge by hand; do not overwrite an existing project policy.
