# Canvas dimensions

Core’s `src/ui/Dialogs.tsx` keeps Width and Height as text while editing so either field can be cleared without inserting a zero. Presets replace both dimensions and preserve the frame rate. Apply converts the dimensions to numbers for `set_renderer`. Keep empty drafts out of the timeline and retain the shared canvas validation in `src/shared/edit/validation.ts`.

Both Desktop editions validate the command in `src/main/controller.ts`. Paired Android and PWA clients rely on the Desktop host for validation, preview and export. Standalone Web validates in `src/ui/local-workspace.ts` and renders locally through `src/ui/local-render/Preview.tsx` and `src/ui/local-render/export.ts`.

To verify, clear each dimension and type a replacement. Check that no leading zero appears. Apply and reopen the dialog to confirm the saved dimensions. Check that a preset preserves the frame rate and that applying a blank dimension leaves the timeline unchanged.
