import { z } from 'zod'

// Single-file Markdown limit shared by the import form and both skill stores.
export const skillBytes = 64 * 1024

export interface SkillItem {
  id: string
  name: string
  description: string
  enabled: boolean
  source: 'bundled' | 'custom' | 'installed'
  category?: string
}
export interface ServerItem {
  id: string
  name: string
  description: string
  enabled: boolean
}
// Only accept registry identities, never npm aliases, paths, tags or version ranges.
const number = '(?:0|[1-9][0-9]*)'
const identifier = '(?:' + number + '|[0-9]*[A-Za-z-][A-Za-z0-9-]*)'
const exactVersion = new RegExp(
  '^' + number + '(?:\\.' + number + '){2}(?:-' + identifier + '(?:\\.' + identifier + ')*)?$',
)
export const libraryRequirementSchema = z.strictObject({
  name: z
    .string()
    .max(214)
    .regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/, 'Use a public npm package name.'),
  version: z.string().regex(exactVersion, 'Use an exact npm version.'),
})
export type LibraryRequirement = z.infer<typeof libraryRequirementSchema>
export interface LibraryItem extends LibraryRequirement {
  enabled: boolean
}
export interface LibrarySearchResult extends LibraryRequirement {
  description?: string
}
export interface ExtensionCatalog {
  skills: SkillItem[]
  servers: ServerItem[]
  libraries?: LibraryItem[]
}
export interface Reference {
  kind: 'skill' | 'media' | 'clip' | 'server' | 'library'
  id: string
  label: string
}
export interface ServerConfig {
  name: string
  description: string
  transport: 'http' | 'stdio'
  url: string
  command: string
  args: string[]
  env: string[]
}
export interface ServerHeader {
  name: string
  value: string
}
export interface ServerDetails extends ServerItem, ServerConfig {
  reviewId?: string
  hasToken: boolean
  hasOAuth: boolean
  signedOut?: boolean
  headerCount: number
  tools: {
    name: string
    description: string
    changed?: boolean
    unavailable?: boolean
  }[]
  allowed: string[]
}
