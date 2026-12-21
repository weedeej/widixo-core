import type { Provider } from '../../../shared/bridge'
import type { ApiOptions } from './assistant'
import type { MediaConnection } from './media-protocol'
import type { AnalysisSession } from './analysis'

export type BrokerPath = '/provider' | '/completion' | '/analysis'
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
    },
    context: () => send('/provider', { tool: 'cloud_context' }),
    async complete(body, running = signal) {
      await beforeComplete?.()
      return send('/completion', { ...body, ...binding }, running)
    },
  }
}
