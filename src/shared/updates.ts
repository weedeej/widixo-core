export type UpdateStatus = { current: string; folder?: string } & (
  { state: 'no-feed' | 'current' | 'unmanaged' } | { state: 'available'; latest: string; bytes: number }
)
