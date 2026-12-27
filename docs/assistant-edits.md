# Long API edits

Web and Desktop Standard use the [shared editing loop](../src/main/assistant/api/assistant.ts) with an API provider. By default, edits can continue while they make progress, with no total round or action limit. For long projects the assistant plans and checks sections, then reviews the assembled cut for continuity, sound, timing and duration.

## Limits and usage

In **Settings → Usage & limits**, enter a positive whole number for either limit and choose **Save limits**. Clear a field and save to restore **Unlimited**. Change limits between edits.

- Each decision by the editing model counts toward **Rounds**, including the final reply. Summaries and native media analysis can make additional provider requests.
- Each attempted tool call counts toward **Actions**, including failures. A reply can request up to 12 actions. If the full batch would exceed the remaining allowance, none of that batch runs.

A correction during an edit keeps the existing counts. Each new message after the edit ends starts fresh. Select the token count below the composer to see usage reported by the provider for **This turn**. These limits do not cap spending.

## Delegated API work

The [worker manager](../src/main/assistant/api/assistant-workers.ts) starts subagents and specialist reviews with a focused assignment and optional source samples. Workers can delegate further. Each uses the [same editing loop](../src/main/assistant/api/assistant.ts), selected tools, media pool, host approvals and turn limits. Worker rounds, actions and provider tokens count toward the same turn. Stopping a parent cancels its descendants. Completed edits remain in the project.

Desktop Standard can run composition code through its configured renderer and approval flow. Standalone Web offers its browser tools. Android and PWA companions rely on Desktop for execution. Codex CLI has its own delegation path. Host integrations should pass their existing tool catalog and approval handlers to `assistApi` and propagate cancellation to provider and tool calls.

To verify, delegate a title edit through a second worker, collect the report and check the timeline and turn usage. Cancel a parent during a nested request and check that the request stops. On Desktop, decline a delegated composition and verify that it does not run.

## Pauses and continuation

You can stop an edit at any time. If [repeated actions](../src/main/assistant/api/edit-stalls.ts) return no new results, Widixo prompts the model to change course and pauses if it remains stuck. Reviewing different footage can produce new evidence even when the same tool runs repeatedly.

Completed changes remain in the project. When there is progress to report, Widixo [summarizes it](../src/main/assistant/api/edit-progress.ts) in the conversation without another provider call. Send a follow-up in the same project to continue. The assistant checks the current timeline or draft and saved observations against your latest instructions. Continuing grants no permission to retry an external request.

## Messages and creative briefs

Desktop and standalone Web share the [composer](../src/ui/Composer.tsx) and [brief dialog](../src/ui/BriefDialog.tsx). Paired Android and PWA clients send their input to Desktop. The composer accepts long drafts and updates, including pasted text and inserted mentions. The brief keeps five questions, displays all supplied choices and accepts long written answers. Keep the [API tool schema](../src/main/assistant/api/assistant-tools.ts) and [answer validation](../src/main/assistant/brief.ts) aligned with the UI. Provider context and transport limits still apply.

On each client, paste more than 16,000 characters, type a suffix, open and dismiss the mention picker and check that the suffix survives. Insert a mention and verify the complete message and an in-progress update reach the host or Web editor. Select a fifth choice, write more than 800 characters on another question, navigate back and forward, then verify both answers after submission.

## Mention and extension selections

The [shared parser](../src/shared/composer.ts) deduplicates mentions and checks selected IDs and labels against live options without a count limit. Desktop and its paired Android and PWA clients use the host’s extension catalog. Desktop’s `src/main/extensions/mcp.ts` binds only approved tools. Saving more headers or selecting more tools leaves discovery paging and description size checks intact. Standalone Web’s `src/ui/local-skills.ts` resolves only explicitly selected, enabled guides in the current browser account. It has no MCP connections.

Send a message and a mid-edit update with more than 24 mentions, including more than five skills. On Desktop and paired clients include more than four servers. Repeat a mention and verify the guide appears once. Disable a selected guide before sending and check for a stale reference error. Reopen a saved server with multiple headers and verify all selected tools load and unapproved tools stay unavailable.

## Integration and verification

- [Settings](../src/ui/Settings.tsx) and the [composer](../src/ui/Sidebar.tsx) use the [editor bridge](../src/shared/bridge.ts). Desktop Standard stores limits in the active profile through `src/main/controller.ts`. Paired Android and PWA clients can view the host’s limits. Only Desktop can change them. Codex CLI runs independently, including on Desktop Local.
- Web uses `src/ui/local-edit-limits.ts` for the current account in this browser. [Context management](../src/main/assistant/api/chat-context.ts) checks tokens, bytes and the [message count](../src/main/assistant/api/model-context.ts) shared with Web’s `src/cloud/server.ts`. Each native video read retains its own safeguard in `src/cloud/media-analysis.ts`.
- Run the [focused editing checks](../src/main/assistant/api/edit-loop.test.ts) for long edits, stalls, action batches and cancellation. Resume an interrupted edit and check for duplicate actions. Verify that long histories preserve corrections and pending samples, and that paired clients cannot change host limits.
