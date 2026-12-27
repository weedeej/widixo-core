import type { AssistantStatus, Event } from './bridge'

// Only structured questions and approvals interrupt a turn. Progress labels
// and streamed messages can change repeatedly without prompting the user.
export class AssistantNotifications {
  private turn?: AssistantStatus
  private brief = false
  private approval = false

  constructor(private publish: (event: Extract<Event, { type: 'assistant_status' }>) => void) {}

  observe(event: Event) {
    if (!this.turn) return
    if (event.type === 'progress') this.brief = !!(event.value?.brief || event.value?.mediaLink)
    else if (event.type === 'host_approval') this.approval = !!event.value
    else return
    const status = this.brief || this.approval ? 'Input' : 'Working'
    if (this.turn.status !== status) this.send(status)
  }

  private send(status: AssistantStatus['status'] | null) {
    if (!this.turn) return
    if (status) this.turn = { ...this.turn, status }
    this.publish({ type: 'assistant_status', value: status ? this.turn : null })
  }

  async run<T>(project: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    signal.throwIfAborted()
    this.turn = { id: crypto.randomUUID(), project, status: 'Working' }
    this.brief = this.approval = false
    try {
      this.send('Working')
      const result = await work()
      this.send(signal.aborted ? null : 'Done')
      return result
    } catch (error) {
      this.send(null)
      throw error
    } finally {
      this.turn = undefined
    }
  }
}
