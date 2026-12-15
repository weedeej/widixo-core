import { z } from 'zod'

// Structured schemas must work under the editor's script policy.
z.config({ jitless: true })
