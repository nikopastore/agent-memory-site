# Cookbook

Start with the [evidence contract](../agents.md). The stdio recipes use the local preview. Other recipes illustrate optional external integrations, not tested provider integrations. Review the privacy implications before sending any part of a vault elsewhere.

| Recipe | When to use it |
|---|---|
| [Claude Code (MCP)](claude-code.md) | You use Claude Code daily and want it to share memory with the rest of your tools. |
| [Cursor (MCP)](cursor.md) | Same, but for Cursor. |
| [Codex CLI (MCP)](codex.md) | Same, but for OpenAI Codex CLI. |
| [LangChain](langchain.md) | You're building a custom agent / chain and want chunks-as-retriever. |
| [LlamaIndex](llamaindex.md) | Same, LlamaIndex flavor. |
| [Mem0](mem0.md) | Push compiled chunks into Mem0 as long-term memory. |
| [Letta / MemGPT](letta.md) | Import vault into a Letta agent as an archival memory block. |
| [OpenAI Memory tool](openai-memory.md) | Seed an OpenAI Assistant's memory with vault chunks. |
| [GitHub Action](github-action.md) | Build and deploy your vault on every push, with provenance. |

For this source preview, build the bundled public fixtures with `npm run build:demo`. Use separate, reviewed outputs for any new audience.
