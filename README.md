<img src="assets/icon.png" width="72" height="72" alt="Widixo">

# Widixo Core

Widixo Core is the shared editing engine and React editor used by Widixo Desktop, Web and Companion. It handles timelines, scene layout, audio analysis, music synthesis, creative direction and project history. The shared API assistant coordinates editor actions, media samples, optional original file uploads and model requests on Web and Desktop. Each application supplies its own local media decoder, renderer and approval controls.

## Try a timeline edit

Install Node.js 22.16 or newer and run `npm ci` followed by `npm run build`. This package exposes TypeScript source for a TypeScript-aware bundler. Its root entry is independent of Electron and hosted services.

```ts
import { edit, validateTimeline, type Project } from '@widixo/core'

const project: Project = {
  id: 'demo', name: 'Morning', media: [],
  timeline: { width: 1280, height: 720, fps: 30, renderer: 'production', clips: [] },
}

const timeline = edit(project, {
  tool: 'add_title', args: { start: 0, text: 'First light' },
})
const issues = validateTimeline({ ...project, timeline })
```

## Where to start

- [Timeline editing](src/shared/edit/commands.ts) validates commands and returns a new timeline. The caller decides when to commit it.
- [Project storage](src/shared/store.ts) keeps undo, redo, checkpoints and project history behind a storage adapter.
- [Creative direction](src/shared/direction.ts) separates reusable style decisions from the source-specific [storyboard](src/shared/production.ts).
- [Source review](src/shared/perception/context.ts) ties visual observations to reviewed frame times. Applications supply the decoders.
- [Audio synthesis](src/shared/synth/wav.ts) produces original instrumental music as PCM samples.
- [Scene visuals](src/shared/visuals.tsx) share layout and timing across Remotion renderers. The application supplies media access and the renderer.
- [The editor bridge](src/shared/bridge.ts) defines the commands, events and media resolution the React UI expects. Install the bridge before importing the UI entry.

Run focused checks for the behavior you change. For example, `npx tsx --test src/shared/edit/tracks.test.ts` checks track editing.

## License and brand

The [MIT license](LICENSE) covers Widixo’s original code. Dependencies retain their own licenses. In particular, review the [Remotion license](https://www.remotion.dev/docs/license) before distributing an application or running a commercial rendering service.

The canonical [mark](assets/icon.svg) and [lettering](assets/wordmark.svg) are the source for the application icons. The code license grants no rights to represent another product as an official Widixo release.
