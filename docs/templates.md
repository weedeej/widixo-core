# Creative templates

Core keeps the answers on the timeline. In `src/shared/production-session.ts`, `set_direction` updates supplied fields. A blank field means the decision is still open. The timeline schema in `src/shared/edit/validation.ts` allows these drafts. Older clients that require every field to contain text may reject a partial draft.

In `src/shared/direction.ts`, `templateDirection` combines the recorded answers with supplied changes. `missingDirection` treats blank fields as unanswered. Existing text is retained because older saves do not record its origin. A supplied answer remains valid even if it matches a suggestion. `captureDirection` can infer pace from the cut for suggestions. It never fills a missing answer during a save.

The form in `src/ui/Production.tsx` keeps suggestions separate until the user accepts them. Assistant saves use `src/main/assistant/brief.ts` to ask about unanswered fields. `src/shared/editor-tools.ts` and `src/shared/store.ts` enforce complete templates even when the form is bypassed.

A rule can carry a YouTube link, soundtrack name or beat cue the user wants to reuse. The template stores the reference as text and leaves the media in its library. Keep private dialogue and project notes out of shared rules. Core API guidance in `src/main/assistant/api/assistant.ts` and Desktop Codex guidance in `src/main/codex/instructions.ts` direct the assistant to reuse original media only across projects sharing that media library and to verify the destination selection and timing. Neither matching IDs nor npm library versions establish shared media access.

## Integration and verification

Desktop Standard and Local use the host store through `src/main/controller.ts`. Android and the paired PWA answer through the host session. Standalone Web uses its own store through `src/ui/local-workspace.ts` and shares the validation without Desktop's npm library tools.

Open a cut without direction, enter a story and request suggestions. Check that the story remains intact and suggested timing requires acceptance. Try saving by name through the assistant. Confirm the questions cover only missing decisions, cancellation leaves the library unchanged and completing the answers saves a reusable template. Reopen that template and verify its answers. On a paired client, check the result in the host library. Try a rule naming a soundtrack and beat with a YouTube link. Reopen it and verify the reference survives. Check the cue against selected media in a project sharing the library. In a separate library or with that track deselected, confirm the assistant asks for a source before using it.
