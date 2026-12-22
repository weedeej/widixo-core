import assert from 'node:assert/strict'
import { test } from 'node:test'
import { availableTools } from './assistant-tools'

test('only an opted-in editing assistant offers HTTP requests, including text-only models', () => {
  const offersHttp = (extract: boolean, enabled?: boolean) =>
    availableTools(false, extract, false, false, false, false, undefined, enabled).some(
      ({ function: tool }) => tool.name === 'http_request',
    )
  assert.equal(offersHttp(false), false)
  assert.equal(offersHttp(false, true), true)
  assert.equal(offersHttp(true, true), false)
})
