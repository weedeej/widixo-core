# Media sharing and footage inspection

Desktop Standard and standalone Web use the provider form in `src/ui/CloudSettings.tsx`. They select connections independently. Sharing permissions belong to the saved connection across devices. Desktop Local has no account provider. Paired Android and PWA clients use the Desktop host’s selection and permissions.

A new connection starts with sharing off. Checking the box enables video analysis, audio analysis and original uploads. Clearing it revokes all three. A mixed checkbox lists the permissions already granted. Saving unrelated fields preserves those flags. Changing the default model clears permission for originals and changing the destination clears all three.

Keep the separate `vision`, `audio` and `originals` flags in the Web vault (`src/cloud/providers.ts`) for compatibility. Consent does not imply model support. Core’s `src/main/assistant/api/media-protocol.ts` and Web’s `src/cloud/provider.ts` enforce media restrictions. The broker checks the selected connection, default model and upload route before sending originals.

Verify in Standard and Web by reopening a sample-only connection after an unrelated save. Confirm samples remain available and originals remain blocked. Check the box and verify supported uploads on the default model and rejection on unsupported routes. Change models and confirm originals require fresh consent. Clear the box, reopen and verify no media can be sent.

## Native inspection

Base recommendations on the model actually used for the turn. Check video and audio separately. A model recommendation grants no sharing rights. Core’s `src/shared/capabilities.ts` selects a route from model capabilities and permissions. A model with image input alone can review frames. It cannot hear dialogue or inspect a video directly.

On account connections, Core’s `src/main/assistant/api/assistant.ts` and `analysis.ts` prefer supported native analysis for `inspect_ranges` and `inspect_audio`. Web’s `src/cloud/media-analysis.ts` handles provider requests. When a native route is unavailable or fails, use only permitted alternatives, such as sampled frames or audio. Sample access alone never authorizes an original upload.

Desktop Standard and Local run Codex through Desktop’s `src/main/codex/agent.ts` and `media.ts`. Check the active model, connector availability and Desktop’s own video and audio sharing preferences before recommending native inspection. Local contact sheets provide visual evidence when the connector cannot inspect the footage. Paired clients follow the same host decisions.

For source coverage, match observations to exact delivered sample times within the chosen source interval (`src/shared/perception/coverage.ts`). Use returned `native.times` or displayed sheet times in `record_context`. A requested timestamp or a free-form video summary alone leaves coverage incomplete. Only report sound when audio was actually reviewed.

On account connections, `survey_sources` reviews a centered video interval within the existing range limit. A provider timeout or transport failure affects only that source. When permitted, sheets cover failed reads and supplement sparse video evidence. Video-only routes report sources without visual evidence, including photos, as unavailable. Stop, source replacement, permission errors and quota errors interrupt the survey. Verify by interrupting one read in a mixed batch and checking the delivered timestamps for each source.

Verify by switching between a native video model and an image-only model with the same footage. Check that recommendations and tool results reflect the active model. Repeat with sharing denied and with the connector unavailable. Confirm fallback respects each permission, a summary alone leaves the interval uncovered, and a matching observation at a delivered sample time supplies evidence.

## Object tracking

Desktop supplies `track_object` through its host catalog. Standalone Web and read-only extraction omit it. For account providers, Core’s `analysis.ts` sends a normalized starting box and source times through a permitted client video read or silent video sample. The first target is the selected source time. This request excludes neighboring footage, original uploads and sound. Desktop’s `src/main/perception/tracking.ts` validates positions against delivered times. Codex can supply boxes after native inspection and frame review. Desktop can use its local OpenCV tracker when native review is unavailable or inconclusive.

Verify with a distinctive moving subject, then obscure it. Check that positions begin at the selected box, follow observed source times and stop at loss. Disable sharing and confirm local tracking works without media requests when OpenCV is installed. A proposed standalone Web port would need a browser tracker and host integration in addition to the shared inspection logic.
