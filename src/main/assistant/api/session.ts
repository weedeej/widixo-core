import type { Provider } from '../../../shared/bridge'
import type { ApiOptions } from './assistant'
import {
  allowsOriginal,
  directVideoBytes,
  originalBytes,
  originalRequest,
  type MediaConnection,
  type MediaResponse,
} from './media-protocol'
import type { AnalysisSession } from './analysis'

export type BrokerPath = '/provider' | '/completion' | '/analysis' | '/analysis/original'
export type BrokerRequest = (
  path: BrokerPath,
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<any>

// Both clients use the same protocol. Pin the account's selected provider,
// connection and model for the full edit, including workers and media reads.
export async function apiSession(
  apiId: string,
  request: BrokerRequest,
  signal: AbortSignal,
  update: (provider: Provider) => void,
  open: AnalysisSession['open'],
  beforeComplete?: () => Promise<void>,
): Promise<Pick<ApiOptions, 'complete' | 'analysis' | 'vision' | 'context'>> {
  const send = (path: BrokerPath, body: Record<string, unknown>, running = signal) => {
    running.throwIfAborted()
    return request(path, { ...body, providerId: apiId }, running)
  }
  const capabilities = (args: object): Promise<MediaConnection> =>
    send('/provider', { tool: 'cloud_capabilities', args })
  const connection = await capabilities({})
  signal.throwIfAborted()
  const { activeModel, defaultModel } = connection.provider
  const model = activeModel || defaultModel
  if (!model || connection.provider.apiId !== apiId)
    throw new Error('Select a provider and model to edit with.')
  const binding = { model, connectionId: connection.connectionId }
  // Each edit owns its hosted handles. Do not repeat a failed upload in the
  // same turn, and never reuse a handle after relinking or changing sources.
  const originals = new Map<string, string | undefined>()
  const inline = new Map<string, MediaResponse>()
  update(connection.provider)
  return {
    vision: connection.vision,
    analysis: {
      connection,
      update,
      open,
      async verify(verify) {
        const result = await capabilities({ ...binding, verify })
        if (
          result.connectionId !== binding.connectionId ||
          result.provider.activeModel !== model ||
          result.provider.apiId !== apiId
        )
          throw new Error('The provider or model changed. Start a new request.')
        return result.provider
      },
      post: (body) => send('/analysis', body),
      async original(media, decoder, start, end, mode) {
        signal.throwIfAborted()
        const key = JSON.stringify([media.id, media.path, media.kind, media.duration])
        const interval = JSON.stringify([key, start, end])
        if (mode === 'inline') {
          const prior = inline.get(interval)
          if (prior) return prior
        } else if (originals.has(key)) {
          const id = originals.get(key)
          if (!id) return
          const result: MediaResponse = await send('/analysis', {
            ...binding,
            kind: 'hosted',
            id,
            start,
            end,
          })
          // The broker immediately deletes an unusable upload. Fall back on
          // the next range too, without sending an expired handle or retrying.
          if (result.state !== 'done' || !result.id) originals.set(key, undefined)
          return result
        } else originals.set(key, undefined)
        const original = await decoder.original?.().catch(() => undefined)
        signal.throwIfAborted()
        if (!original?.size || !allowsOriginal(connection, original.type)) return
        const fields = originalRequest.safeParse({
          ...binding,
          providerId: apiId,
          kind: media.kind,
          mime: original.type,
          hasAudio: media.hasAudio,
          duration: media.duration,
          start,
          end,
          ...(mode === 'inline' && { mode }),
        })
        if (!fields.success) return
        if (fields.data.kind === 'video') {
          const limit =
            mode === 'inline'
              ? Math.min(connection.inlineVideoBytes ?? 0, directVideoBytes)
              : Math.min(connection.hostedVideoBytes ?? 0, originalBytes.video)
          if (original.size > limit) return
        } else if (!connection.hostedAudio || original.size > originalBytes.audio) return
        const response: MediaResponse = await send('/analysis/original', { ...fields.data, original })
        if (mode === 'inline') inline.set(interval, { ...response, usage: undefined })
        else if (response.state === 'done' && response.id) originals.set(key, response.id)
        return response
      },
      async release() {
        // An interrupted edit should still ask the broker to delete the files.
        // The broker also owns expiry and session teardown if the device left.
        const jobs = [...originals.values()].map(async (id) => {
          if (id)
            await send('/analysis', { ...binding, kind: 'release', id }, new AbortController().signal)
        })
        originals.clear()
        inline.clear()
        await Promise.allSettled(jobs)
      },
    },
    context: () => send('/provider', { tool: 'cloud_context' }),
    async complete(body, running = signal) {
      await beforeComplete?.()
      return send('/completion', { ...body, ...binding }, running)
    },
  }
}
