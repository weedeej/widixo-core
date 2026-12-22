export type UpdateStatus = { current: string; folder?: string; github?: 'Setup' | 'Portable' } & (
  | { state: 'no-feed' | 'current' | 'unmanaged' | 'offline' | 'invalid' }
  | { state: 'available'; latest: string; bytes: number }
)
