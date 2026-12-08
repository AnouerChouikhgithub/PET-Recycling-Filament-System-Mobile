/**
 * 3awedlou realtime service (mobile).
 *
 * Same conceptual interface as web-app/src/realtime/realtimeService.ts —
 * the transport (WebSocket/SSE) is not deployed yet, so the service runs in
 * honest polling mode and surfaces that fact to the UI. When the backend
 * realtime hub ships, only this file changes; screens keep their interface.
 */
import { AppState, type AppStateStatus } from 'react-native'
import { machinesApi } from '../api'
import type { MachineDashboardView, MachineTelemetry } from '../data/api'

export type RealtimeTransport = 'websocket' | 'polling'

export interface RealtimeHandlers {
  onTelemetry?: (telemetry: MachineTelemetry | null, dashboard: MachineDashboardView) => void
  onMachineStatus?: (dashboard: MachineDashboardView) => void
  onMachineEvent?: (event: { type: string; payload: Record<string, unknown>; occurredAt: string }) => void
}

/**
 * Home and Machine run on this one tick: 3 s while the app is foregrounded.
 * `AppState` stops the timer in the background, so a suspended app never keeps
 * polling and a resumed app is not frozen on stale numbers.
 */
const REFRESH_MS = 3_000

class RealtimeService {
  private handlers: RealtimeHandlers = {}
  private machineId: string | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false
  private inFlight = false
  private appStateWatched = false
  // A configured URL is not a transport until a real client is implemented.
  private readonly transport: RealtimeTransport = 'polling'

  get mode(): RealtimeTransport {
    return this.transport
  }

  get isRunning(): boolean {
    return this.running
  }

  /** No-op until the WebSocket hub exists — kept for interface stability. */
  connect(_url?: string): void {}

  disconnect(): void {
    this.stopPolling()
    this.running = false
  }

  subscribeToMachine(machineId: string): void {
    if (this.machineId === machineId && this.running) return
    this.stopPolling()
    this.machineId = machineId
    this.running = true
    this.startPolling()
  }

  unsubscribe(): void {
    this.stopPolling()
    this.machineId = null
    this.running = false
  }

  onTelemetry(cb: NonNullable<RealtimeHandlers['onTelemetry']>): () => void {
    this.handlers.onTelemetry = cb
    return () => {
      if (this.handlers.onTelemetry === cb) delete this.handlers.onTelemetry
    }
  }

  onMachineStatus(cb: NonNullable<RealtimeHandlers['onMachineStatus']>): () => void {
    this.handlers.onMachineStatus = cb
    return () => {
      if (this.handlers.onMachineStatus === cb) delete this.handlers.onMachineStatus
    }
  }

  onMachineEvent(cb: NonNullable<RealtimeHandlers['onMachineEvent']>): () => void {
    this.handlers.onMachineEvent = cb
    return () => {
      if (this.handlers.onMachineEvent === cb) delete this.handlers.onMachineEvent
    }
  }

  /** The polling period, so a screen can state the real cadence. */
  get refreshMs(): number {
    return REFRESH_MS
  }

  /** One immediate refresh — used after user actions. */
  refreshNow(): void {
    if (this.running && isForeground()) void this.poll()
  }

  /**
   * A backgrounded app must not keep polling: the OS may suspend/kill the
   * timer anyway, and the numbers shown on resume would be stale. Pause when
   * the app leaves the foreground and refresh IMMEDIATELY when it returns
   * (BUGS-TO-FIX F12). Bound once: this service is an app-lifetime singleton.
   */
  private watchAppState(): void {
    if (this.appStateWatched) return
    this.appStateWatched = true
    AppState.addEventListener('change', (state: AppStateStatus) => {
      if (!this.running) return
      if (state === 'active') this.startPolling()
      else this.stopPolling()
    })
  }

  private startPolling(): void {
    this.watchAppState()
    this.stopPolling()
    if (!isForeground()) return // the AppState listener resumes us
    void this.poll()
    this.timer = setInterval(() => void this.poll(), REFRESH_MS)
  }

  private stopPolling(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private async poll(): Promise<void> {
    if (!this.machineId || this.inFlight) return
    this.inFlight = true
    try {
      const dashboard = await machinesApi.dashboard(this.machineId)
      this.handlers.onTelemetry?.(dashboard.telemetry, dashboard)
      this.handlers.onMachineStatus?.(dashboard)
    } catch {
      // surfaced by the owning screen's error state; keep polling
    } finally {
      this.inFlight = false
    }
  }
}

/**
 * `currentState` is briefly 'unknown' at startup, so only the two states that
 * really mean "not on screen" count as backgrounded.
 */
function isForeground(): boolean {
  const state = AppState.currentState
  return state !== 'background' && state !== 'inactive'
}

export const realtimeService = new RealtimeService()
