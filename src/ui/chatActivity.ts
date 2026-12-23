import type { Message } from '../shared/bridge'
import { httpMessages } from '../shared/http-request'
import { tracksOf, type Project } from '../shared/model'
import { chatError, chatText } from './chatText'

export type Activity = { tool: string; calls: Message[] }

export const analysisActivity = /^(Analyzing .+) via (native|media processing)$/s

const toolName = (name: string) =>
  name
    .trim()
    .replace(/[_\s]+/g, ' ')
    .toLowerCase()

/** Group only adjacent invocations. A reply or a standalone error ends the run. */
export function groupMessages(messages: Message[]) {
  const rows: (Message | Activity)[] = []
  for (const message of messages) {
    if (message.role !== 'tool' && !(message.role === 'error' && message.detail)) {
      rows.push(message)
      continue
    }
    // Analysis headings contain source filenames, whose case and underscores matter.
    const tool = analysisActivity.test(message.text) ? message.text : toolName(message.text)
    const previous = rows.at(-1)
    if (previous && 'calls' in previous && previous.tool === tool) previous.calls.push(message)
    else rows.push({ tool, calls: [message] })
  }
  return rows
}

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function readCall(raw: string) {
  // Old projects cap each stored detail at 3,000 characters. Recover the
  // complete arguments and target if the result was clipped mid-timeline.
  const split = raw.indexOf(',"result":')
  const clipped = raw.endsWith('… [truncated]') && split > 0
  try {
    return fields(JSON.parse(clipped ? raw.slice(0, split) + '}' : raw))
  } catch {
    return {}
  }
}

const words = (value: unknown) => (typeof value === 'string' ? chatText(value) : '')
const numeric = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const round = (x: number) => Number(x.toFixed(3))
const seconds = (n: unknown) => (numeric(n) ? round(n) + ' s' : '')
const at = (n: unknown) => (numeric(n) ? 'At ' + seconds(n) : '')
const percent = (n: unknown) => (numeric(n) ? round(100 * n) + '%' : '')
const amount = (n: unknown, noun: string) => (numeric(n) ? n + ' ' + noun + (n === 1 ? '' : 's') : '')
const count = (items: unknown, noun: string) => (Array.isArray(items) ? amount(items.length, noun) : '')
const join = (...values: string[]) => values.filter(Boolean).join(' · ')
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const quote = (s: string) => s && '“' + s + '”'
const volume = (n: unknown) => (n === 0 ? 'Muted' : percent(n))
// Keep command arguments, logs, script text and specialist prompts out of the
// conversation even when a task fails or an older detail was truncated.
const productionSteps: Record<string, [label: string, failure: string]> = {
  http_request: ['Send HTTP request', 'The HTTP request did not finish.'],
  mcp_tool: ['Use connected tool', 'The connected tool could not complete this request.'],
  open_extension: ['Load extension', 'The selected extension is unavailable.'],
  workshop_status: ['Check production workspace', 'Check Node.js and npm on your desktop.'],
  prepare_workshop: ['Prepare workspace', 'Check Node.js, npm and your internet connection.'],
  run_script: ['Run production task', 'The production task could not finish.'],
  write_script: ['Save production script', 'The script could not be saved to this project.'],
  install_packages: ['Install packages', 'The workspace could not install the requested packages.'],
  render_composition: ['Render composition', 'The composition could not be rendered.'],
  collect_job: ['Check background task', 'The background result is unavailable.'],
  publish_media: ['Add generated media', 'The result could not be added to Media.'],
  consult_specialists: ['Get specialist reviews', 'The specialist review could not finish.'],
  spawn_agent: ['Start subagent', 'The subagent could not start.'],
  wait_agent: ['Collect subagent work', 'The subagent could not finish its work.'],
  cancel_agent: ['Stop subagent', 'The subagent could not be stopped.'],
  search_remotion: ['Find Remotion guidance', 'The Remotion search could not finish.'],
  read_remotion: ['Read Remotion guidance', 'The Remotion reference is unavailable.'],
  read_skill_reference: ['Read skill reference', 'The skill reference is unavailable.'],
  import_url: ['Import from URL', 'Unable to import media from this URL.'],
  import_youtube: ['Import from YouTube', 'Unable to import this YouTube video.'],
  search_youtube: ['Search YouTube', 'The YouTube search could not finish.'],
  web_search: ['Search public documentation', 'The documentation search could not finish.'],
}
const labels: Record<string, string> = {
  survey_sources: 'Sample project footage',
  inspect_ranges: 'Inspect selected moments',
  record_context: 'Save source notes',
  recall_context: 'Find saved moments',
  discover_moments: 'Find moments',
  annotate_moment: 'Note a moment',
  music_map: 'Map music cues',
  draft_storyboard: 'Plan rough cut',
  open_storyboard: 'Resume rough cut',
  review_storyboard: 'Review rough cut',
  set_direction: 'Record creative direction',
  explain_scene: 'Describe scene',
  set_audio_envelope: 'Shape volume',
  inspect_media: 'Review media',
  inspect_frames: 'Review frames',
  detect_downbeats: 'Find downbeats',
  detect_beats: 'Find beats',
  get_timeline: 'Review timeline',
  evaluate_sync: 'Check beat sync',
  validate_timeline: 'Check timeline',
  generate_music: 'Compose music',
  checkpoint: 'Save checkpoint',
  save_template: 'Save creative template',
  update_template: 'Update creative template',
  draft_graphics: 'Draft motion graphics',
  append_clips: 'Add selection to timeline',
  set_renderer: 'Set rendering mode',
  export_otio: 'Export edit list',
  show_editor: 'Show in editor',
  read_result: 'Review more details',
  add_audio_track: 'Add soundtrack',
  render_final: 'Export video',
  render_frame: 'Review a frame',
  transcribe: 'Transcribe speech',
}

export function activityLabel(tool: string) {
  const key = toolName(tool).replaceAll(' ', '_')
  if (Object.hasOwn(productionSteps, key)) return productionSteps[key][0]
  return Object.hasOwn(labels, key) ? labels[key] : title(chatText(tool)) || 'Editing step'
}

export function progressLabel(label: string) {
  const key = toolName(label).replaceAll(' ', '_')
  return Object.hasOwn(productionSteps, key) ? productionSteps[key][0] : label
}

/** Only approved, readable fields reach the chat. Never fall back to stringifying a result. */
export function describeCall(message: Message, project: Project) {
  const detail = readCall(message.detail || '')
  const tool = toolName(
    analysisActivity.test(message.text) && typeof detail.tool === 'string' ? detail.tool : message.text,
  )
  const key = tool.replaceAll(' ', '_')
  if (Object.hasOwn(productionSteps, key)) {
    // Saved projects can contain arbitrary diagnostics. Show only known HTTP outcomes.
    if (key === 'http_request') {
      if (message.role === 'tool')
        return message.detail === httpMessages.omitted ? httpMessages.omitted : ''
      if (message.detail === httpMessages.declined)
        return 'The HTTP request was declined. Nothing was sent.'
      return (
        Object.values(httpMessages).find((value) => message.detail === value) ?? productionSteps[key][1]
      )
    }
    if (message.role === 'error') return productionSteps[key][1]
    const { activity, reviews, total } = fields(detail.result)
    if (typeof activity === 'string' && !/[\r\n`{}]/.test(activity)) return words(activity)
    if (key === 'consult_specialists') return count(reviews, 'review')
    if (key === 'search_remotion') return amount(total, 'guide')
    return ''
  }
  if (message.role === 'error') return chatError(message.detail || message.text)
  const { args, result, target } = detail
  const a = fields(args)
  const r = fields(result)
  const before = fields(target)
  const clip = project.timeline.clips.find((c) => c.id === a.clipId)
  const source = project.media.find((m) => m.id === (a.mediaId ?? clip?.mediaId))
  const name = words(before.name) || words(clip?.text) || words(source?.name)
  const track = a.trackId
    ? words(tracksOf(project.timeline).find((row) => row.id === a.trackId)?.name)
    : a.track
      ? title(words(a.track)) + ' track'
      : ''
  const size = numeric(r.width) && numeric(r.height) ? r.width + ' × ' + r.height : ''
  const timeline = join(count(r.clips, 'clip'), seconds(r.duration))
  const tempo = numeric(r.bpm) ? round(r.bpm) + ' BPM' : ''
  switch (tool) {
    case 'append clips':
      return count(a.mediaIds, 'source')
    case 'survey sources':
      return join(
        numeric(r.surveyed) && numeric(r.total)
          ? r.surveyed + ' of ' + amount(r.total, 'source') + ' sampled'
          : '',
        Array.isArray(r.unavailable) && r.unavailable.length
          ? r.unavailable.length + ' unavailable'
          : '',
        numeric(r.remaining) && r.remaining > 0 ? r.remaining + ' remaining' : '',
      )
    case 'inspect ranges':
      return count(r.ranges ?? a.ranges, 'selection')
    case 'record context':
      return numeric(r.saved) ? amount(r.saved, 'note') + ' saved' : ''
    case 'recall context':
      return join(words(a.query), amount(r.total, 'moment'))
    case 'draft storyboard':
    case 'draft graphics':
    case 'open storyboard':
      return join(count(r.shots, 'scene'), seconds(r.duration))
    case 'review storyboard':
      return join(seconds(r.duration), size, count(r.findings, 'note'))
    case 'discover moments':
      return join(amount(r.indexed, 'source'), amount(r.total, 'moment'))
    case 'music map':
      return join(name, tempo, count(r.sections, 'section'))
    case 'set direction':
      return words(a.story) || 'Updated editing preferences'
    case 'annotate moment':
      return join(name, at(a.time), words(a.note))
    case 'explain scene':
      return join(words(a.role), words(a.reason))
    case 'add layer':
      return title(words(fields(a.layer).kind))
    case 'create collage':
      return title(words(a.layout))
    case 'set audio envelope':
      return join(name, count(a.points, 'point'))
    case 'inspect media':
      return join(name || words(r.name), count(result, 'source'), seconds(r.duration), tempo)
    case 'inspect frames':
      return join(name, Array.isArray(a.times) ? a.times.map(seconds).join(', ') : 'Sampled storyboard')
    case 'generate music':
      return join(title(words(r.style)), tempo, seconds(r.duration), amount(r.beats, 'beat'))
    case 'analyze music':
      return join(name, tempo, count(r.beats, 'beat'))
    case 'detect beats':
      return join(name, count(result, 'beat'))
    case 'detect downbeats':
      return join(name, count(result, 'downbeat'))
    case 'detect scenes':
      return join(name, count(result, 'scene change'))
    case 'transcribe':
      return join(name, count(result, 'speech segment'))
    case 'track object':
      return join(name, at(a.time), seconds(a.duration))
    case 'evaluate sync': {
      if (r.beats === 0) return 'No beats found on an audible track.'
      if (Array.isArray(r.cuts)) {
        if (!r.cuts.length) return 'No cuts to compare yet.'
        const hits = r.cuts.filter((c) => fields(c).onBeat).length
        return hits + ' of ' + r.cuts.length + ' cuts on beat'
      }
      return percent(r.score)
    }
    case 'validate timeline':
      if (Array.isArray(r.errors) && Array.isArray(r.offline))
        return (
          join(
            r.errors.length ? count(r.errors, 'issue') : '',
            r.offline.length ? count(r.offline, 'missing file') : '',
          ) || 'No issues found.'
        )
      return ''
    case 'render frame':
      return at(a.time)
    case 'render preview':
    case 'preview template':
    case 'render final':
      return join(at(a.time), seconds(r.duration ?? a.duration), size)
    case 'checkpoint':
      return quote(words(a.name))
    case 'list templates':
    case 'search templates':
      return join(quote(words(a.query)), count(result, 'template'))
    case 'validate template':
      return Array.isArray(result) && !result.length ? 'No issues found.' : count(result, 'issue')
    case 'inspect template':
    case 'modify parameters':
    case 'compose templates':
    case 'create template':
    case 'save template':
    case 'update template':
      return join(quote(words(r.name) || words(a.name)), count(fields(r.timeline).clips, 'slot'))
    case 'read result':
      return count(r.items, 'item')
    case 'clear track':
      return join(track, numeric(r.affected) ? amount(r.affected, 'clip') + ' removed' : '')
    case 'add track':
      return words(a.name) || title(words(a.type)) + ' track'
    case 'update track':
      return words(a.name) || track
    case 'set beat track':
      return a.trackId ? track : 'Automatic'
    case 'reorder track':
      return track
    case 'shift track':
      return join(
        track,
        numeric(a.seconds) ? seconds(Math.abs(a.seconds)) + (a.seconds < 0 ? ' earlier' : ' later') : '',
        amount(r.affected, 'clip'),
      )
    case 'close track gaps':
      return join(
        track,
        a.preserveLeadingGap ? 'Kept the opening gap' : 'Started at zero',
        amount(r.affected, 'clip'),
      )
    case 'set track volume':
      return join(track, volume(a.volume), amount(r.affected, 'clip'))
    case 'add title':
    case 'update title':
      return join(quote(words(a.text) || name), at(a.start), seconds(a.duration))
    case 'insert clip':
    case 'add audio track':
      return join(name, track, at(a.start), seconds(a.duration))
    case 'split clip':
      return join(name, at(a.time))
    case 'trim clip':
      return join(
        name,
        at(a.start),
        numeric(a.from) ? 'Trimmed ' + seconds(a.from) + ' from start' : '',
        seconds(a.duration),
      )
    case 'move clip':
      return join(name, track, at(a.start))
    case 'reorder clip':
      return join(name, timeline)
    case 'remove clip':
      return join(name, at(before.start), a.ripple ? 'Closed the gap' : '', timeline)
    case 'add speed ramp':
      return join(name, count(a.points, 'speed change'))
    case 'set playback speed':
      return join(name, numeric(a.speed) ? a.speed + '×' : '')
    case 'set volume':
      return join(name, volume(a.volume))
    case 'snap to beat':
      return join(
        name,
        title(words(a.edge) || 'start') + ' aligned to ' + (a.downbeats ? 'downbeat' : 'beat'),
      )
    case 'add transition':
      return join(
        name,
        a.type === 'none' ? 'Fade removed' : a.type === 'white' ? 'Fade from white' : 'Fade from black',
        seconds(a.duration),
      )
    case 'add keyframe':
    case 'remove keyframe':
      return join(
        name,
        numeric(a.zoom) ? 'Zoom ' + percent(a.zoom) : '',
        numeric(a.time) ? seconds(a.time) + ' into clip' : '',
      )
    case 'apply effect':
      return join(name, a.effect === 'none' ? 'Effect removed' : title(words(a.effect)))
    case 'apply color grade':
      return join(
        name,
        numeric(a.brightness) ? 'Brightness ' + percent(a.brightness) : '',
        numeric(a.contrast) ? 'Contrast ' + percent(a.contrast) : '',
        numeric(a.saturation) ? 'Saturation ' + percent(a.saturation) : '',
      )
    case 'set canvas':
      return join(size, numeric(r.fps) ? r.fps + ' fps' : '')
    case 'clear timeline':
      return 'Originals kept in Media.'
    default:
      return name || timeline
  }
}
