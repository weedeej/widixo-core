# Clear chat

The confirmation in `src/ui/Dialogs.tsx` sends `clear_chat`. In `src/shared/store.ts`,
`Store.clearChat()` empties the active project’s observation file and clears the transcript,
tool activity, progress and compacted summary. A fresh optional `chatResetId` marks the
session so a repeated prompt after sync starts a new conversation. Older sessions have
no marker. Preserve the marker and the empty observation list when syncing.

`src/shared/perception/context.ts` discards cached observations and inspection credit
when the marker changes. The rough cut keeps its story, decisions and source coverage
for review. Clearing removes event text, observations and uncertainty from each shot.
`src/ui/Production.tsx` hides the empty notes. New cuts still require reviewed context.
User media descriptions, timeline history, usage and permissions stay saved.

Desktop routes the command through `src/main/controller.ts`. Standard’s
`src/main/accounts/documents.ts` checks the reset marker before restoring device-local
tool selections, so old selections cannot attach to a repeated prompt. Paired Android and PWA
clients use that host’s project. Standalone Web uses `src/ui/local-workspace.ts` and
browser storage. Both hosts serialize the command with editing tasks.

To verify, record an observation and stage a draft. Clear chat, reopen or sync the
project and repeat the prompt. Check that recall returns no notes, the existing draft
still passes review, and the other project’s transcript and observations remain.
