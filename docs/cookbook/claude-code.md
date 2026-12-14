# Claude Code over stdio

After [building the source and a site](../agents.md), point the client to absolute paths:

```sh
claude mcp add --transport stdio agent-memory -- node /absolute/repo/dist/cli/index.js mcp --site /absolute/site --recall-only
claude mcp list
```

Ask for a current decision using `recall_memory` and have the agent cite the evidence. Rebuild when the source changes. A new build of the same mode is picked up on a subsequent call. If the mode changes, review the intended audience and restart the connection deliberately.

The [Claude Code MCP reference](https://code.claude.com/docs/en/mcp) covers project scope and client details. For tools that can access historical text, see [agent integration](../agents.md).
