import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement, type ContextType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { edit } from '../shared/edit'
import type { Project } from '../shared/model'

test('the timeline and destination list show extra tracks only while populated', async (t) => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { widixo: {} } })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })
  const { EditorContext } = await import('./editor')
  const { TimelineEditor } = await import('./Timeline')
  const { TrackPlacement } = await import('./TrackPlacement')
  const project: Project = {
    id: 'demo',
    name: 'Demo',
    media: [],
    timeline: { width: 1280, height: 720, fps: 30, clips: [] },
  }
  const render = () =>
    renderToStaticMarkup(
      createElement(
        EditorContext.Provider,
        {
          value: { project, previewProject: project, time: 0, timelineTab: 'timeline' } as ContextType<
            typeof EditorContext
          >,
        },
        createElement(TimelineEditor),
        createElement(TrackPlacement, { type: 'title', value: 'title', onChange: () => {} }),
      ),
    )
  const headers = () => [...render().matchAll(/aria-label="([^"]+) track actions"/g)].map((m) => m[1])
  const defaults = ['Titles', 'Video', 'Audio']
  assert.deepEqual(headers(), defaults)
  project.timeline = edit(project, { tool: 'add_track', args: { type: 'title', name: 'Captions' } })
  const trackId = project.timeline.tracks!.find((row) => row.name === 'Captions')!.id
  assert.doesNotMatch(render(), /Captions/)
  project.timeline = edit(project, { tool: 'add_title', args: { trackId, text: 'On screen' } })
  assert.deepEqual(headers(), ['Captions', ...defaults])
  assert.match(render(), /Captions<\/option>/)
  project.timeline = edit(project, { tool: 'clear_track', args: { trackId } })
  assert.deepEqual(headers(), defaults)
  assert.doesNotMatch(render(), /Captions/)
})
