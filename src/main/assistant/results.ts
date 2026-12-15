import { z } from 'zod'

const query = z.strictObject({
  resultId: z.string(),
  path: z
    .array(z.union([z.string(), z.int().nonnegative()]))
    .max(12)
    .optional(),
  offset: z.int().nonnegative().optional(),
  limit: z.int().min(1).max(500).optional(),
})
export const readResultTool = {
  type: 'function',
  name: 'read_result',
  description:
    'Read a page of a large result in this turn. Path is an array of field names or indexes, e.g. ["timeline","clips"]. Offset is zero-based.',
  inputSchema: z.toJSONSchema(query, { io: 'input' }),
}

// Preserve valid JSON and IDs even for long transcripts, songs and timelines.
// Large arrays advertise their exact path and length for follow-up reads.
export class Results {
  private data = new Map<string, unknown>()
  private serial = 0
  format(value: unknown): string {
    const full = JSON.stringify(value) ?? 'null'
    if (full.length <= 22000) return full
    const resultId = 'result-' + ++this.serial
    this.data.set(resultId, value)
    if (this.data.size > 16) this.data.delete(this.data.keys().next().value!)
    function summarize(node: unknown, path: (string | number)[]): unknown {
      if (Array.isArray(node) && JSON.stringify(node).length > 2000) {
        const sample = []
        for (const item of node) {
          if (sample.length >= 12 || JSON.stringify([...sample, item]).length > 1800) break
          sample.push(item)
        }
        return { resultId, path, length: node.length, sample }
      }
      if (typeof node === 'string' && node.length > 3000)
        return { resultId, path, length: node.length, sample: node.slice(0, 500) }
      if (node && typeof node === 'object')
        return Object.fromEntries(
          Object.entries(node).map(([key, v]) => [key, summarize(v, [...path, key])]),
        )
      return node
    }
    return JSON.stringify(summarize(value, []))
  }
  read(args: unknown) {
    const { resultId, path = [], offset = 0, limit = 100 } = query.parse(args)
    let value = this.data.get(resultId)
    for (const key of path) {
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, key))
        throw new Error('Unknown field')
      value = Reflect.get(value, key)
    }
    if (typeof value !== 'string' && !Array.isArray(value))
      throw new Error('Use a listed result ID and array or text path.')
    let items = value.slice(offset, offset + limit)
    while (items.length > 1 && JSON.stringify(items).length > 18000)
      items = items.slice(0, Math.ceil(items.length / 2))
    return {
      offset,
      total: value.length,
      items,
      next: offset + items.length < value.length ? offset + items.length : null,
    }
  }
}

// Pipeline errors may include full source paths, command lines and Python traces.
// Keep those in the local log, send the agent only actionable editor diagnostics.
export function feedback(error: unknown) {
  const message = error instanceof Error ? error.message : 'Tool failed'
  if (/ENOENT|no such file|cannot find the file/i.test(message))
    return 'Source or processing dependency is missing. Check the file or ask the user to relink.'
  if (/whisper|python/i.test(message))
    return 'Local analysis could not run. Check Python and the configured local model or package.'
  if (/ffmpeg|ffprobe|[a-z]:[\\/]|(?:^|\s)\/\S|\\\\|Traceback/i.test(message))
    return 'Media processing failed. Check source properties, ranges, and the local diagnostic in the activity log.'
  return message.slice(0, 1200)
}
