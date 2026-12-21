import type { ModelOptions } from './bridge'

export const openAI = 'https://api.openai.com/v1'
export const openRouter = 'https://openrouter.ai/api/v1'
export const defaultAuth = { authHeader: 'Authorization', authPrefix: 'Bearer' }

// Returned only when opening the connected session picker. Keep the full
// catalog out of ordinary status checks and editing requests.
export interface CloudModelCatalog {
  models: string[]
  options: ModelOptions[]
}

export const batchModelMessage =
  'OpenRouter runs this model through its Batch API. Choose a live model without “:batch” for interactive editing. Live pricing may be higher.'

export function isOpenRouterBatch(baseUrl: string, model: string) {
  return model.endsWith(':batch') && baseUrl.replace(/\/+$/, '').toLowerCase() === openRouter
}

// Only the public connection settings cross back from the API to the browser.
export interface CloudConnection {
  restoreError?: string
  connected: boolean
  providers: string[]
  baseUrl: string
  model: string
  vision: boolean
  audio?: boolean
  authHeader: string
  authPrefix: string
  headerNames: string[]
}

export type SavedProvider = Omit<CloudConnection, 'providers' | 'restoreError' | 'connected'> & {
  id: string
}
export interface ProviderDirectory extends CloudConnection {
  selectedId?: string
  saved: SavedProvider[]
}

export type CloudAccount = { id: string; email: string; method?: 'email' | 'google' | 'openai' }
