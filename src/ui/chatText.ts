// Chat is a presentation layer. Do not edit saved messages or tool results.
function endOfData(text: string, start: number) {
  let depth = 0
  let quoted = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (quoted && c === '\\') i++
    else if (c === '"') quoted = !quoted
    else if (!quoted && (c === '{' || c === '[')) depth++
    else if (!quoted && (c === '}' || c === ']') && --depth === 0) return i + 1
  }
  // A streamed response may end in the middle of an object.
  return text.length
}

export function chatText(text: string) {
  // Leave ordinary editing notes such as [intro] and [00:10] intact.
  const data =
    /\{\s*(?=["}\\]|$)|\[\s*(?=["[{\]]|(?:-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|null|true|false)\s*(?:,|\]|$)|$)/gi
  const source = text.replace(/```json\b[\s\S]*?(?:```|$)/gi, '').replace(/```/g, '')
  let plain = ''
  let start = 0
  for (let match = data.exec(source); match; match = data.exec(source)) {
    plain += source.slice(start, match.index)
    start = endOfData(source, match.index)
    data.lastIndex = start
  }
  return (plain + source.slice(start))
    .replace(/\b(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|[a-f0-9]{32,}|result-\d+)\b/gi, '')
    .replace(/``/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A structured reply can still contain a useful sentence for the editor. */
export function chatReply(text: string) {
  // The assistant occasionally includes script examples, even mid-stream.
  const plain = chatText(text.replace(/```[\s\S]*?(?:```|$)/g, ''))
  if (plain) return plain
  try {
    const payload = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
    const message = [payload?.summary, payload?.message, payload?.text, payload?.content].find(
      (part) => typeof part === 'string' && chatText(part),
    )
    if (message) return chatText(message)
  } catch {
    // Streaming responses can stop at any character.
  }
  return ''
}

export function chatError(message: string) {
  const raw = message.replace(/^(?:ZodError|Error|TypeError):\s*/, '')
  if (/^Unknown clip\b/i.test(raw)) return 'That clip is no longer on the timeline.'
  if (/^Unknown media ID/i.test(raw)) return 'That source is no longer in Media.'
  if (/^Survey the selected pool/.test(raw)) return 'Some selected sources still need a first look.'
  if (/^Missing reviewed context|^Use an exact displayed sample/.test(raw))
    return 'The assistant needs to inspect the selected frames and record what happens there.'
  if (/^Use explain_scene/.test(raw)) return 'Some revised shots still need an editorial explanation.'
  if (/^Inspect the soundtrack/.test(raw)) return 'The assistant needs to check the soundtrack first.'
  if (/^Provide story,/.test(raw)) return 'The rough cut needs a summary of how its scenes connect.'
  if (/ENOENT|no such file|cannot find the file/i.test(raw))
    return 'A source or editing component is missing. Check the file and relink it if needed.'
  if (/Traceback|ffmpeg|ffprobe|[a-z]:[\\/]/i.test(raw))
    return 'Media processing failed. Check the source file and the selected time range.'
  if (/^\s*[\[{]/.test(raw)) {
    try {
      const data = JSON.parse(raw)
      const issue = Array.isArray(data) ? data[0] : data
      if (Array.isArray(issue?.path) && typeof issue.path[0] === 'string') {
        const field = chatText(issue.path[0].replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
        if (field) return 'Check the ' + field + ' value and try again.'
      }
      const reason = issue?.message ?? issue?.error?.message ?? issue?.error
      if (typeof reason === 'string' && chatText(reason)) return chatText(reason)
    } catch {
      // Older logs can contain only the first part of a validation error.
    }
  }
  return chatText(raw) || 'This step could not be completed. Check the edit and try again.'
}
