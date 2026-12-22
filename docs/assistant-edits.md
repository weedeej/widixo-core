# Long API edits

Web and Desktop Standard use the [shared editing loop](../src/main/assistant/api/assistant.ts) with an API provider. By default, edits can continue while they make progress, with no total round or action limit. For long projects the assistant plans and checks sections, then reviews the assembled cut for continuity, sound, timing and duration.

## Limits and usage

In **Settings → Usage & limits**, enter a positive whole number for either limit and choose **Save limits**. Clear a field and save to restore **Unlimited**. Change limits between edits.

- Each decision by the editing model counts toward **Rounds**, including the final reply. Summaries, specialist reviews and native media analysis can make additional provider requests.
- Each attempted tool call counts toward **Actions**, including failures. A reply can request up to 12 actions. If the full batch would exceed the remaining allowance, none of that batch runs.

A correction during an edit keeps the existing counts. Each new message after the edit ends starts fresh. Select the token count below the composer to see usage reported by the provider for **This turn**. These limits do not cap spending.

## Pauses and continuation

You can stop an edit at any time. If [repeated actions](../src/main/assistant/api/edit-stalls.ts) return no new results, Widixo prompts the model to change course and pauses if it remains stuck. Reviewing different footage can produce new evidence even when the same tool runs repeatedly.

Completed changes remain in the project. When there is progress to report, Widixo [summarizes it](../src/main/assistant/api/edit-progress.ts) in the conversation without another provider call. Send a follow-up in the same project to continue. The assistant checks the current timeline or draft and saved observations against your latest instructions. Continuing grants no permission to retry an external request.

## Integration and verification

- [Settings](../src/ui/Settings.tsx) and the [composer](../src/ui/Sidebar.tsx) use the [editor bridge](../src/shared/bridge.ts). Desktop Standard stores limits in the active profile through `src/main/controller.ts`. Paired Android and PWA clients can view the host’s limits. Only Desktop can change them. Codex CLI runs independently, including on Desktop Local.
- Web uses `src/ui/local-edit-limits.ts` for the current account in this browser. [Context management](../src/main/assistant/api/chat-context.ts) checks tokens, bytes and the [message count](../src/main/assistant/api/model-context.ts) shared with Web’s `src/cloud/server.ts`. Each native video read retains its own safeguard in `src/cloud/media-analysis.ts`.
- Run the [focused editing checks](../src/main/assistant/api/edit-loop.test.ts) for long edits, stalls, action batches and cancellation. Resume an interrupted edit and check for duplicate actions. Verify that long histories preserve corrections and pending samples, and that paired clients cannot change host limits.
