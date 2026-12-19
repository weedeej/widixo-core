import { skillBytes } from './extensions'

// A Markdown import only fills the editor. No files, executable hooks
// or permissions are taken from its header.
export function readSkillMarkdown(filename: string, markdown: string) {
  if (!/\.md$/i.test(filename) || new TextEncoder().encode(markdown).byteLength > skillBytes)
    throw new Error('Choose a Markdown file up to 64 KiB.')
  let text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const metadata = new Map<string, string>()
  if (/^---[ \t]*\n/.test(text)) {
    const header = text.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/)
    if (!header) throw new Error('Close the skill header with a line containing three dashes.')
    const lines = header[1].split('\n')
    for (let i = 0; i < lines.length; i++) {
      const pair = lines[i].match(/^(name|description):[ \t]*(.*)$/)
      if (!pair) continue
      let value = pair[2].trim()
      if (/^[>|][+-]?$/.test(value)) {
        const block = []
        while (/^[ \t]/.test(lines[i + 1] ?? '')) block.push(lines[++i].trim())
        value = block.join(' ')
      } else if (value.startsWith('"') && value.endsWith('"')) {
        try {
          value = JSON.parse(value)
        } catch {
          throw new Error('Check the quotes in the skill header.')
        }
      } else if (value.startsWith("'") && value.endsWith("'")) {
        value = value.slice(1, -1).replace(/''/g, "'")
      }
      metadata.set(pair[1], value)
    }
    text = text.slice(header[0].length)
  }
  if (!text.trim() || text.includes('\0'))
    throw new Error('Choose a file with readable Markdown instructions.')
  const heading = text.match(/^#\s+(.+)/m)?.[1].trim()
  const title = filename.toLowerCase() === 'skill.md' ? heading : filename.slice(0, -3)
  return {
    name: (metadata.get('name') || title || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, ''),
    description: metadata.get('description') || heading || 'Imported Markdown instructions',
    content: text.trim(),
  }
}
