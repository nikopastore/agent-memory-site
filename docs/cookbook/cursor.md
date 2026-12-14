# Cursor over stdio

Build the source and a site as shown in the [agent guide](../agents.md). Configure a local MCP server in your project, substituting absolute paths:

```json
{
  "mcpServers": {
    "agent-memory": {
      "command": "node",
      "args": ["/absolute/repo/dist/cli/index.js", "mcp", "--site", "/absolute/site", "--recall-only"]
    }
  }
}
```

Review the server before enabling it. Test by asking the agent for a cited current decision via `recall_memory`. Keep private paths out of shared configuration. Legacy `.cursorrules` generation is a separate, explicit export; it is not needed for MCP.
