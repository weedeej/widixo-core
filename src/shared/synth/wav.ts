import { arrange, random, rate, type ScoreOptions } from './arrangement'
import { prepare, type Part } from './instruments'

export type { ScoreOptions } from './arrangement'
const block = 12288

function header(frames: number) {
  const bytes = frames * 4 // stereo, 16 bits per sample
  const large = bytes + 36 > 0xffffffff
  const wav = new Uint8Array(large ? 80 : 44)
  if (!Number.isSafeInteger(bytes + wav.length) || frames <= 0)
    throw new RangeError('The requested duration cannot be represented as a WAV file.')
  const view = new DataView(wav.buffer)
  const encoder = new TextEncoder()
  wav.set(encoder.encode(large ? 'RF64' : 'RIFF'))
  view.setUint32(4, large ? 0xffffffff : 36 + bytes, true)
  wav.set(encoder.encode('WAVE'), 8)
  if (large) {
    // RF64 stores the true sizes in ds64 before fmt, with no extra table entries.
    wav.set(encoder.encode('ds64'), 12)
    view.setUint32(16, 28, true)
    view.setBigUint64(20, BigInt(bytes + wav.length - 8), true)
    view.setBigUint64(28, BigInt(bytes), true)
    view.setBigUint64(36, BigInt(frames), true)
  }
  const fmt = wav.length - 32
  wav.set(encoder.encode('fmt '), fmt)
  view.setUint32(fmt + 4, 16, true)
  view.setUint16(fmt + 8, 1, true)
  view.setUint16(fmt + 10, 2, true)
  view.setUint32(fmt + 12, rate, true)
  view.setUint32(fmt + 16, 4 * rate, true)
  view.setUint16(fmt + 20, 4, true)
  view.setUint16(fmt + 22, 16, true)
  wav.set(encoder.encode('data'), fmt + 24)
  view.setUint32(fmt + 28, large ? 0xffffffff : bytes, true)
  return wav
}

function mix(parts: Part[], options: ScoreOptions, frames: number) {
  const { bpm, style, seed } = options
  const noise = random(seed ^ 0x152f64ea)
  const buses = {
    drums: new Float32Array(block * 2),
    bass: new Float32Array(block * 2),
    chords: new Float32Array(block * 2),
    melody: new Float32Array(block * 2),
  }
  const { drums, bass, chords, melody } = buses
  const pcm = new Uint8Array(block * 4)
  const view = new DataView(pcm.buffer)
  const beat = (rate * 60) / bpm
  const duck = style === 'electronic' ? 0.56 : 0.32
  const pump = Math.exp(-1 / (0.092 * rate))
  const lastKick = parts.findLast((part) => part.voice === 'kick')!.start
  const fade = Math.min(frames * 0.22, beat * 1.65, rate * 1.1)
  const brightness = style === 'lofi' ? 0.56 : 0.92
  const depth = style === 'cinematic' ? 0.24 : style === 'funk' ? 0.083 : 0.13
  const echo = new Float32Array(Math.round(beat * 0.75) * 2)
  let echoL = 0,
    echoR = 0
  const a = new Float32Array(1663),
    b = new Float32Array(2099)
  const c = new Float32Array(2749),
    d = new Float32Array(3319)
  let lowL = 0,
    lowR = 0,
    dcL = 0,
    dcR = 0
  let first = 0,
    nextBeat = 0,
    trigger = 0,
    pulse = 0

  return (start: number) => {
    const stop = Math.min(start + block, frames)
    for (const bus of Object.values(buses)) bus.fill(0)
    while (first < parts.length && parts[first].end <= start) first++
    for (let n = first; n < parts.length && parts[n].start < stop; n++) {
      const part = parts[n]
      if (part.end <= start) continue
      const { gain, pan, wave, release, hold } = part
      const l = gain * Math.sqrt(1 - pan)
      const r = gain * Math.sqrt(1 + pan)
      const bus = buses[part.bus]
      const end = Math.min(stop, part.end)
      for (let i = Math.max(start, part.start); i < end; i++) {
        const j = i - part.start
        const x = wave[j] * (j < hold || !release.length ? 1 : release[j - hold])
        const offset = 2 * (i - start)
        bus[offset] += x * l
        bus[offset + 1] += x * r
      }
    }
    for (let i = start; i < stop; i++) {
      const l = (i - start) * 2
      const r = l + 1
      if (i <= lastKick && i >= Math.round(nextBeat)) {
        trigger = 1
        nextBeat += beat
      }
      // Smooth the sidechain attack so sustained notes don't click on a kick.
      pulse += 0.014 * (trigger - pulse)
      trigger *= pump
      // Dotted eighth repeats alternate sides and lose brightness on each pass.
      const pos = (2 * i) % echo.length
      echoL += 0.38 * (echo[pos] - echoL)
      echoR += 0.38 * (echo[pos + 1] - echoR)
      echo[pos] = (melody[r] + echoR) * 0.34
      echo[pos + 1] = (melody[l] + echoL) * 0.19

      // A four-line feedback delay network. The orthogonal sum/difference
      // matrix scatters the early reflections into a decaying stereo field.
      const ai = i % a.length,
        bi = i % b.length,
        ci = i % c.length,
        di = i % d.length
      const ab = a[ai] + b[bi],
        cd = c[ci] + d[di]
      const ba = a[ai] - b[bi],
        dc = c[ci] - d[di]
      const sendL = (chords[l] * 0.7 + melody[l] + echoL + drums[l] * 0.095) * depth
      const sendR = (chords[r] * 0.7 + melody[r] + echoR + drums[r] * 0.095) * depth
      a[ai] = sendL + 0.37 * (ab + cd)
      b[bi] = sendR + 0.37 * (ba + dc)
      c[ci] = sendR + 0.37 * (ab - cd)
      d[di] = sendL + 0.37 * (ba - dc)
      const musicL =
        chords[l] * (1 - duck * pulse) +
        bass[l] * (1 - 0.83 * pulse) +
        (melody[l] + echoL + ba + cd) * (1 - 0.21 * pulse)
      const musicR =
        chords[r] * (1 - duck * pulse) +
        bass[r] * (1 - 0.83 * pulse) +
        (melody[r] + echoR + ab - dc) * (1 - 0.21 * pulse)
      lowL += brightness * (musicL + drums[l] - lowL)
      lowR += brightness * (musicR + drums[r] - lowR)
      dcL += 0.0029 * (lowL - dcL)
      dcR += 0.0029 * (lowR - dcR)
      const gain = 32767 * 0.74 * Math.min(1, i / 90, (frames - i - 1) / fade)
      // Leave headroom for inter-sample peaks. Dither only at PCM conversion.
      const dither = i && i < frames - 1 ? noise() - noise() : 0
      view.setInt16(l * 2, Math.round(gain * Math.tanh(0.83 * (lowL - dcL)) + dither), true)
      view.setInt16(r * 2, Math.round(gain * Math.tanh(0.83 * (lowR - dcR)) - dither), true)
    }
    return pcm.subarray(0, (stop - start) * 4)
  }
}

/** Write stereo WAV chunks. Each chunk is reused once write resolves. */
export async function renderWav(
  write: (chunk: Uint8Array<ArrayBuffer>) => Promise<void>,
  options: ScoreOptions,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<void> {
  signal.throwIfAborted()
  let last = -1
  function report(fraction: number) {
    const value = Math.floor(fraction * 100)
    if (value > last) onProgress(value / 100)
    last = value
    signal.throwIfAborted()
  }
  report(0)
  const frames = Math.round(options.duration * rate)
  await write(header(frames))
  signal.throwIfAborted()
  const parts = await prepare(arrange(options), options, signal, (p) => report(p * 0.2))
  signal.throwIfAborted()
  const render = mix(parts, options, frames)
  for (let start = 0; start < frames; start += block) {
    signal.throwIfAborted()
    await write(render(start))
    report(0.2 + 0.79 * Math.min(1, (start + block) / frames))
  }
  report(1)
}
