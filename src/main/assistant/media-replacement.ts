import { z } from 'zod'
import type { Event } from '../../shared/bridge'

export class MediaSignInRequired extends Error {
  constructor(kind: 'media' | 'web' = 'media') {
    super(`This link requires sign-in. Provide a public HTTPS ${kind} link.`)
  }
}

const response = z.strictObject({
  id: z.uuid(),
  url: z
    .string()
    .trim()
    .pipe(z.url({ protocol: /^https$/ }))
    .refine((value) => {
      const url = new URL(value)
      return !url.username && !url.password
    }),
})

export class MediaReplacement {
  private pending?: { id: string; finish: (url: string) => void }

  async run<T>(
    url: string,
    run: (url: string) => Promise<T>,
    signal: AbortSignal,
    emit: (event: Event) => void,
    kind: 'media' | 'web' = 'media',
  ): Promise<T> {
    for (;;) {
      signal.throwIfAborted()
      try {
        const result = await run(url)
        signal.throwIfAborted()
        return result
      } catch (error) {
        signal.throwIfAborted()
        if (!(error instanceof MediaSignInRequired) || this.pending) throw error
      }
      const id = crypto.randomUUID()
      url = await new Promise<string>((resolve, reject) => {
        const abort = () => {
          this.pending = undefined
          reject(signal.reason)
        }
        signal.addEventListener('abort', abort, { once: true })
        this.pending = {
          id,
          finish: (value) => {
            signal.removeEventListener('abort', abort)
            resolve(value)
          },
        }
        emit({
          type: 'progress',
          value: { label: `Waiting for a public ${kind} link`, mediaLink: { id, kind } },
        })
      })
      signal.throwIfAborted()
      emit({
        type: 'progress',
        value: { label: kind === 'web' ? 'Sending HTTP request' : 'Importing media' },
      })
    }
  }

  answer(raw: unknown) {
    const input = response.safeParse(raw)
    if (!input.success) throw new Error('Enter a public HTTPS link without credentials.')
    if (!this.pending || input.data.id !== this.pending.id)
      throw new Error('This link request has closed.')
    const { finish } = this.pending
    this.pending = undefined
    finish(input.data.url)
    return true
  }
}

export function userMediaLinks(text: string): Set<string> {
  const userLinks = new Set<string>()
  for (const link of text.match(/(?<![\w/:=?&])https?:\/\/[^\s<>"']+/gi) ?? []) {
    userLinks.add(link)
    userLinks.add(link.replace(/[.,!;:)\]}]+$/, ''))
  }
  return userLinks
}
