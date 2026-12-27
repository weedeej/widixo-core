// The broker and the editor must reserve the same amount for the reply.
// A missing window is intentional for providers that only list model IDs.
export type ModelContext = { window?: number; output?: number }
export const defaultContext: ModelContext = {}
export const contextExceeded = 'The request exceeds this model’s context window.'
// Media sample and decoder safeguard only. Chat uses provider context limits.
export const requestBytes = 6 * 1024 * 1024
export const requestMessages = 256

function minimum(...values: unknown[]) {
  const sizes = values.filter((n): n is number => Number.isSafeInteger(n) && Number(n) > 0)
  return sizes.length ? Math.min(...sizes) : undefined
}

export function modelContext(item: any): ModelContext {
  return {
    window: minimum(
      item?.context_length,
      item?.context_window,
      item?.max_model_len,
      item?.top_provider?.context_length,
    ),
    output: minimum(
      item?.max_output_tokens,
      item?.max_completion_tokens,
      item?.top_provider?.max_output_tokens,
      item?.top_provider?.max_completion_tokens,
    ),
  }
}
