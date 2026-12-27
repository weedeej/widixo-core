# Multiple timeline tracks

The editor keeps the original title, video and audio rows visible. Add a track with its first clip or move a clip to a new track from the inspector. An extra row disappears when its last clip leaves. Its ID and settings remain in the project until the track is removed. Undo restores the clip and row together.

## Shared behavior

[The model](../src/shared/model.ts) stores tracks in top-to-bottom order. A clip’s `track` describes its type and `trackId` identifies its row. An absent ID selects the original row of that type. Use `tracksOf` for the full list and `visibleTracks` for the rows shown in the editor. A hidden picture still has an editable row.

[Track commands](../src/shared/edit/track-tools.ts) and [clip commands](../src/shared/edit/commands.ts) validate each edit. Clips can overlap on different rows. Ripple, gap closing, volume changes and clearing apply to the chosen track. Type-only bulk requests fail when the type is ambiguous. The [assistant](../src/shared/editor-tools.ts) reports the resolved IDs for both existing and new cuts. [Storyboard edits](../src/shared/production-session.ts) use the draft’s tracks and preserve locked scenes.

The [render plan](../src/shared/edit/render-plan.ts) selects the top visible video at each instant and draws visible titles over it. When a cutaway ends, the lower shot resumes at its elapsed source time. Every unmuted audio and video row contributes sound, including hidden or covered video. [Beat timing](../src/shared/edit/sync.ts) follows the selected reference or automatically chooses an analyzed, audible track, preferring audio. [OpenTimelineIO export](../src/shared/edit/otio.ts) writes populated rows in stack order and separates camera sound from picture.

## Automatic title placement

Core uses the saved canvas dimensions, font size and wrapped lines to reserve vertical space for simultaneous titles on visible tracks. Choosing a position in the inspector fixes that title at its anchor. Older titles without automatic placement metadata keep their anchors too.

[Title layout](../src/shared/title-layout.ts) shares line breaks and line height across the [React renderer](../src/shared/visuals.tsx) and Desktop Quick. Desktop's `src/main/render/graph.ts` centers each line with FFmpeg. Production passes placement through `src/main/render/production.ts`. Standalone Web's `src/ui/local-render/plan.ts` carries the clip into Film. Android and PWA use the host renderer. Font fallback can change glyph widths across platforms.

Compare preview and exported frames with a fixed center title, large overlapping titles that wrap, and a hidden title track. Check the same cut after resizing the canvas and changing the text. When the blocks cannot fit, separation is not guaranteed.

## Platform integration

- **Desktop Standard and Local** use the [timeline](../src/ui/Timeline.tsx), [track controls](../src/ui/TrackActions.tsx) and [placement controls](../src/ui/TrackPlacement.tsx) in Core. Desktop’s `src/main/render/graph.ts` builds the FFmpeg picture and sound plan. Production uses `src/main/render/production.ts` and `composition.tsx` for scenes and titles. Standard account sync validates tracks in `src/main/accounts/documents.ts`.
- **Paired Android and PWA** share the touch editor. The [phone bridge](../src/ui/phone.ts) sends the track ID with each command to Desktop’s `src/main/companion/host.ts`. The paired computer owns the project, preview and export. Use the matching signed Android editor or reload the PWA after updating the host.
- **Standalone Web** applies the same commands in `src/ui/local-workspace.ts`. The browser uses `src/ui/local-render/plan.ts` and `Film.tsx` for local playback and export. Synced project metadata keeps track IDs and order. The browser still needs its local source files.

## Compatibility and verification

[Store](../src/shared/store.ts) reads version 1 and version 2 project sessions. It writes version 2 when the live cut, draft, undo or redo history, or any checkpoint carries track metadata. Older editors reject this format. Update each editor before opening such a project. Sessions that use only the original format remain version 1.

Open an older cut and add a cutaway over a moving shot. Check the underlying shot before and after the cutaway, then hide and mute the upper row independently. Overlap titles, reorder them and compare preview with export. Mix separate soundtracks and switch the beat reference. Lock one row and edit a different one. Empty an extra row, undo, reopen and restore a checkpoint. Repeat the placement from a paired client, then verify the same timing in standalone Web with linked local media. The [focused editor checks](../src/shared/editor-tracks.test.ts) exercise track targeting, saved history and draft isolation.
