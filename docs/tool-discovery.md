# On-demand assistant tools

For ordinary conversation, Widixo omits editing tool schemas and the extension directory. For a clear request such as “trim the clip”, [Core](../src/main/assistant/tool-discovery.ts) suggests matching actions from the host’s allowed catalog. The model can request other actions with `find_tools` using names or keywords. A miss or an `index` query returns names. This also works for newly registered actions. Loading a schema grants no permissions. Each new turn starts fresh.

## Platform behavior

- **Desktop Standard and Local with Codex CLI** register functions when a thread starts. In Desktop’s `src/main/codex/agent.ts` and `toolbox.ts`, the initial functions include discovery and invocation helpers. Later searches return selected schemas and relevant editing guidance. `run_tool` accepts only actions loaded for this turn. The assistant can request a creative brief during the edit without a separate assessment on every message.
- **Desktop extensions with Codex CLI** use `src/main/extensions/updates.ts`. Discovery searches local metadata for enabled skills and approved MCP tools. Opening a skill loads its guide. Mentioning a server with a single approved tool selects that tool. For a server with multiple approved tools, the assistant sees names and requests the needed schema with `open_extension`. Only current handles work with `call_mentioned_tool`. Previous selections help discovery but cannot authorize another call.
- **Desktop Standard with an API provider and standalone Web** use [Core’s assistant](../src/main/assistant/api/assistant.ts). [TurnTools](../src/main/assistant/api/assistant-tools.ts) filters the available functions by provider and host capabilities. [Request preparation](../src/main/assistant/api/chat-context.ts) includes newly loaded schemas in subsequent requests. Discovery counts toward [API edit limits](assistant-edits.md). Providers without tool support receive no tools. Read-only template extraction retains its restricted tool set.
- **Host differences** remain in Desktop’s `src/main/accounts/api-edit.ts` and Web’s `src/ui/local-workspace.ts` and `src/cloud/assistant.ts`. Each resolves selected skills locally. Desktop’s MCP connections stay with Codex CLI. Standalone Web uses its own provider, media permissions and browser tools.
- **Paired Android and PWA** send requests to Desktop. The host controls provider selection, extension access and approvals.

## Verification

Run the [focused discovery checks](../src/main/assistant/tool-discovery.test.ts). Inspect the opening request for a greeting and then a specific edit. Request another action mid-turn and verify the result on the timeline. With Codex, search for a user-added skill and a server with multiple tools, open the selected tool, and confirm disabled entries and stale handles are unavailable. Repeat from a paired client. In standalone Web, confirm that only browser-supported actions can load.
