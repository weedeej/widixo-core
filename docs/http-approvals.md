# Remembered HTTP sites

In **Settings → Data sharing**, revoke an individual site or clear all HTTP approvals. With Request approval enabled, the next request to a revoked site prompts again. Desktop Full access still bypasses prompts.

Core builds the permission from the normalized origin in `src/shared/http-request.ts`. Scheme and port matter. Paths, queries, headers and bodies stay out of the list. The contract in `src/shared/bridge.ts` lets `src/ui/Settings.tsx` list and revoke grants by digest. Older grants remain individually revocable even before another request identifies their origin.

Desktop routes these commands through `src/main/controller.ts` to the profile's `src/main/workshop/approvals.ts` store. Paired Android and PWA requests use the same host decision. Keep management commands off the paired interface. Standalone Web routes them through `src/ui/local-workspace.ts` to account-specific browser storage in `src/ui/local-approvals.ts`. Grants stay outside project sync.

To verify, remember two origins, revoke one and reopen the app. Change paths and payloads and check that only the revoked origin prompts. Repeat from a paired device and confirm the prompt appears only on Desktop. Switch accounts to check isolation and reuse a digest-only grant to check its name appears.

## HTTP recovery

Core’s `executeHttpRequest` rechecks the host permission before retrying a transient GET or HEAD failure. A visible Retry-After header suppresses immediate status retries. Web uses browser fetch and can only read headers exposed by CORS. Desktop also imports WAV responses and never retries an import failure.

The Core API assistant and Desktop Codex keep an `HttpRequestGuard` for the edit. Local validation errors can be fixed before sending. After a payload rejection (400, 413, 415 or 422), the assistant can submit a changed body or Content-Type through the same approval flow. A failed correction returns control for an authorized workaround. Denial, Stop and lost write responses never trigger automatic resubmission.

Use a local server to reject a POST with 422 and inspect the corrected submission. Drop a write reply and verify no duplicate arrives. Return 503 then 200 for a GET and revoke permission between attempts to check the second review. Run these cases through Desktop and standalone Web. Paired clients use the Desktop implementation.
