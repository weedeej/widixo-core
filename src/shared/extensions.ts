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
export interface ExtensionCatalog {
  skills: SkillItem[]
  servers: ServerItem[]
}
export interface Reference {
  kind: 'skill' | 'media' | 'clip' | 'server'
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
  headerCount: number
  tools: { name: string; description: string }[]
  allowed: string[]
}
