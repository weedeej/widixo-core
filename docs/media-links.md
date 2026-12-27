# Replacement media and web links

During an assistant import, a user link that requires sign-in opens the shared
MediaLinkDialog. A public HTTPS replacement continues the original action.
The response travels through answer_media_link with the pending request ID
and stays out of chat. Stop aborts the edit. A late response cannot satisfy a
different request. Manual imports keep the URL field available for retry.

Core's src/main/assistant/media-replacement.ts matches links in the current
request and corrections, handles typed MediaSignInRequired failures and waits
on the edit signal. src/main/assistant/api/assistant.ts exposes import_url only
to editing hosts with an importMedia callback. The host registers the media
with the active production session. The shared bridge sends Progress.mediaLink
to src/ui/main.tsx. Paired Android and PWA clients need a host and editor that
both support this event and answer command.

Desktop validates downloads in src/main/url-media.ts. Its Codex adapter must
keep tool-issued media handles distinct from user links before resolving them.
Standalone Web runs src/ui/local-media/public-media.ts locally. Browser network
and CORS errors can hide HTTP status and cannot establish a sign-in requirement.

For HTTP requests, Core's src/shared/http-request.ts uses executeWithPublicAddress
with a replacement callback only for user links. Embedded user credentials,
401 and 403 with a visible WWW-Authenticate challenge open the web link input.
Each replacement runs through the edit's HTTP guard and site permissions,
including safe read retries. Tool links keep their ordinary HTTP outcomes.
Paired clients answer the same host request with mediaLink.kind set to web.

Verify a sign-in failure followed by a public URL and another edit action in
the same turn. Repeat from a paired client. Check Stop, a stale answer, a
failed tool-issued link and an ordinary network error. None should import
a replacement without a current user response. For HTTP, change origins and
verify approval uses the replacement site. Check that a plain 403 stays an
HTTP error and a challenged 403 prompts when the browser exposes the header.
