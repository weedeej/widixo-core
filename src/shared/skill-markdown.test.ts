import assert from 'node:assert/strict'
import test from 'node:test'
import { skillBytes } from './extensions'
import { readSkillMarkdown } from './skill-markdown'

test('Markdown import reads author fields without processing hooks or executable fields', () => {
  const text =
    "---\r\nname: 'quiet beats'\r\ndescription: >\r\n  Edit video\r\n  to music\r\nhooks: [run]\r\n---\r\n# Adjust tempo"
  assert.deepEqual(readSkillMarkdown('SKILL.md', text), {
    name: 'quiet-beats',
    description: 'Edit video to music',
    content: '# Adjust tempo',
  })
  assert.equal(readSkillMarkdown('My guideline.md', '# Guide').name, 'my-guideline')
  assert.throws(() => readSkillMarkdown('skill.md', '---\nname: broken\n# Test'), /header/)
  assert.throws(() => readSkillMarkdown('skill.md', 'x'.repeat(skillBytes + 1)), /64 KiB/)
})
