import assert from 'node:assert/strict'
import test from 'node:test'
import { edit } from './edit'
import { Store } from './store'

test('only new timeline progress identifies a preview, with the same ID throughout an edit', async () => {
  const store = new Store('test', {
    join: (root, file) => root + '/' + file,
    exists: () => false,
    mkdir() {},
    read() {
      throw new Error('No saved project')
    },
    write() {},
  })
  const title = (text: string, start: number) =>
    edit(store.project, { tool: 'add_title', args: { text, start, duration: 1 } })
  const preview = () => store.snapshot.agent?.previewId
  store.commit(title('Opening', 0))
  const first = await store.withAgent('project', async () => {
    store.log({ role: 'tool', text: 'Inspect timeline' })
    assert.equal(preview(), undefined)
    store.commit(title('Middle', 1))
    const id = preview()
    assert.ok(id)
    store.commit(title('End', 2))
    assert.equal(preview(), id)
    return id
  })
  assert.equal(preview(), undefined)
  const draft = await store.withAgent('empty', async () => {
    store.stage({ revision: 'new', timeline: title('Draft', 3) })
    assert.equal(preview(), undefined)
    store.followStoryboard()
    const id = preview()
    assert.ok(id)
    assert.notEqual(id, first)
    return id
  })
  await store.withAgent('story', async () => {
    assert.equal(preview(), undefined)
    store.stage({ revision: 'updated', timeline: title('Revised', 3) })
    assert.ok(preview())
    assert.notEqual(preview(), draft)
  })
})
