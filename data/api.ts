/**
 * 3awedlou API CONTRACT (mobile copy)
 * -----------------------------------
 * Mirrors the Symfony backend responses EXACTLY — same field names, same
 * enums, same envelope as web-app/src/types/api.ts. When the backend contract
 * changes, update BOTH copies (see backend/docs/api-contract.md).
 */

/** Every API response is wrapped in this envelope. */
export interface ApiEnvelope<T> {
  success: boolean
  data: T
  meta?: Record<string, unknown>
}

export interface ApiErrorBody {
  code: string
  message: string
  details?: Record<string, string[]>
}

/**
 * Machine lifecycle. `offline` is DERIVED by the backend from `lastSeenAt`;
 * devices never report it themselves.
 */
export type MachineStatus = 'idle' | 'heating' | 'extruding' | 'paused' | 'error' | 'offline'

export type SessionStatus = 'in_progress' | 'paused' | 'completed' | 'failed'

export type FilamentQuality = 'excellent' | 'good' | 'fair' | 'poor'

export type MachineCommandType =
  | 'start'
  | 'pause'
  | 'resume'
  | 'stop'
  | 'setTargetTemperature'
  | 'setMotorSpeed'
  | 'setFan'
  | 'setFanA'
  | 'setFanB'

export interface User {
  id: string
  email: string
  name: string
  roles: string[]
  createdAt: string
}

export interface AuthPayload {
  token: string
  tokenType: 'Bearer'
  /** Returned by login/register and rotated by /auth/token/refresh. */
  refresh_token: string
  user: User
}

export interface Machine {
  id: string
  name: string
  identifier: string
  status: MachineStatus
  reportedStatus: MachineStatus
  lastSeenAt: string | null
  secondsSinceLastSeen: number | null
  createdAt: string
  updatedAt: string
  owner: string | null
}

/**
 * One Mega fault code with its text, built from the backend's single
 * FaultCodeTable. `code` 0 is the device's own "no fault" report.
 */
export interface MachineFault {
  code: number
  title: string
  meaning: string
  safeUserActions: string[]
}

export interface MachineTelemetry {
  id: string
  machineId: string
  temperature: number | null
  targetTemperature: number | null
  heaterState: boolean | null
  motorState: boolean | null
  /** Commanded step rate as percent of full speed (0-100); no encoder exists. */
  motorSpeed: number | null
  fanState: boolean | null
  /**
   * Applied duty the Mega reports for the LINKED pair: max(fanSpeedA, fanSpeedB).
   * null = not reported, never 0.
   */
  fanSpeed: number | null
  /** Applied duty of fan A in percent (0-100); null when not reported. */
  fanSpeedA: number | null
  /** Applied duty of fan B in percent (0-100); null when not reported. */
  fanSpeedB: number | null
  /** Mega FaultCode 0-6; null = the device did not report a code (never 0). */
  faultCode: number | null
  /** The table entry for `faultCode`; null = nothing reported. */
  fault: MachineFault | null
  filamentSpeed: number | null
  filamentDiameter: number | null
  energyConsumption: number | null
  extra: Record<string, unknown> | null
  recordedAt: string
}

export interface MachineSession {
  id: string
  machineId: string
  operator: string | null
  startedAt: string
  endedAt: string | null
  status: SessionStatus
  materialInput: number | null
  materialOutput: number | null
  durationMinutes: number | null
  notes: string | null
}

export interface FilamentProduction {
  id: string
  sessionId: string
  batchCode: string
  diameterTarget: number
  diameterActual: number | null
  diameterSamples: number[] | null
  weightGrams: number | null
  lengthMeters: number | null
  durationMinutes: number | null
  material: string
  color: string
  colorHex: string
  quality: FilamentQuality
  notes: string | null
  producedAt: string
}

export interface RecyclingRecord {
  id: string
  sessionId: string
  machineId: string
  inputMaterial: string | null
  inputMassGrams: number | null
  outputMaterial: string | null
  outputMassGrams: number | null
  durationMinutes: number | null
  avgTemperature: number | null
  notes: string | null
  recycledAt: string
}

export interface RecyclingTotals {
  records: number
  inputGrams: number | null
  outputGrams: number | null
}

export interface MachineStatusView {
  machineId: string
  identifier: string
  name: string
  status: MachineStatus
  reportedStatus: MachineStatus
  lastSeenAt: string | null
  secondsSinceLastSeen: number | null
}

export interface MachineDashboardView extends Machine {
  telemetry: MachineTelemetry | null
  activeSessionId: string | null
  activeSession: MachineSession | null
  /** oldest → newest (chart order) */
  recentTelemetry: MachineTelemetry[]
  recyclingTotals: RecyclingTotals
}

/** Latest device ack per command type (from command_ack). */
export interface MachineControlAck {
  command: string
  value: number | null
  state: 'accepted' | 'rejected' | 'pending'
  sentAt: string | null
  acknowledgedAt: string | null
}

/** What the machine last REPORTED (telemetry) — never what was clicked. */
export interface MachineControlApplied {
  machineStatus: string
  /** Applied duty the Mega reports: max(fanAPercent, fanBPercent) when linked. */
  fanPercent: number | null
  fanAPercent: number | null
  fanBPercent: number | null
  motorPercent: number | null
  temperatureC: number | null
  targetTemperatureC: number | null
  heaterOn: boolean | null
  motorOn: boolean | null
  fanOn: boolean | null
  sampledAt: string | null
}

export interface MachineControlDispatchCommand {
  command: MachineCommandType
  value: number | null
  /** sent = guard passed + broker accepted; not_sent = machine offline. */
  state: 'sent' | 'rejected' | 'unavailable' | 'not_sent'
  commandId: string | null
  error: string | null
}

/** Outcome of the commands this PUT produced (not a measurement). */
export interface MachineControlDispatch {
  state: 'sent' | 'offline' | 'unchanged' | 'partial'
  commands: MachineControlDispatchCommand[]
}

/** Saved desired control state (fan / motor / heater target). */
export interface MachineControls {
  fanOn: boolean
  motorOn: boolean
  heaterOn: boolean
  targetTemperatureC: number | null
  /**
   * true = one speed for both fans (`setFan`); false = independent fans
   * (`setFanA` and `setFanB`). Defaults to true on the backend.
   */
  fanLinked: boolean
  /** Desired cooling fan duty in percent (0–100); null = none set. */
  fanPercent: number | null
  /** Desired duty of fan A when `fanLinked` is false; null = none set. */
  fanAPercent: number | null
  /** Desired duty of fan B when `fanLinked` is false; null = none set. */
  fanBPercent: number | null
  motorSpeed: number | null
  motorSteps: number | null
  updatedAt: string | null
  applied: MachineControlApplied
  acks: Record<string, MachineControlAck>
  /** Present only on the PUT response that produced commands. */
  dispatch: MachineControlDispatch | null
}

/** Partial update accepted by PUT /api/machines/{id}/controls. */
export type MachineControlsPatch = Partial<
  Pick<
    MachineControls,
    | 'fanOn'
    | 'motorOn'
    | 'heaterOn'
    | 'targetTemperatureC'
    | 'fanLinked'
    | 'fanPercent'
    | 'fanAPercent'
    | 'fanBPercent'
    | 'motorSpeed'
  >
>

export type CommandDelivery = 'published_to_broker' | 'buffered_not_sent'

export interface MachineCommandResult {
  machineId: string
  identifier: string
  command: MachineCommandType
  value: number | null
  topic: string
  accepted: boolean
  /** Audit-row correlation id; device acks reference it. */
  commandId: string
  /** Broker acceptance only — never proof of physical execution. */
  delivery: CommandDelivery
  /**
   * False on the immediate 202. True only after the backend matched a real
   * MQTT command_ack for this command id and machine to the audit row.
   */
  deviceAcknowledged: boolean
  sentAt: string
  expiresAt: string
}

export type AlertSeverity = 'info' | 'warning' | 'error' | 'success'

/** Client-side alerts — DERIVED from real machine state, never fabricated. */
export interface MachineAlert {
  id: string
  severity: AlertSeverity
  title: string
  message: string
  date: string
  read: boolean
}

/*
 * ---------------------------------------------------------------------------
 * AI agent (read-only assistant). Verified against the committed Symfony
 * controller (src/Controller/Api/AgentController.php):
 *
 *   POST   /api/agent/chat               { conversationId?, message }
 *   DELETE /api/agent/conversations/{id} -> { deleted, conversationId }
 *   DELETE /api/agent/conversations      -> { deleted, count }
 *
 * There is NO conversation-list endpoint: the server loads the last
 * AGENT_CONTEXT_MESSAGES messages itself, so the client sends ONLY the new
 * message (never the transcript).
 *
 * Same field names as web-app/src/types/api.ts — keep both copies in sync.
 * ---------------------------------------------------------------------------
 */

/** One read-only tool the assistant used for a turn. */
export interface AgentToolCall {
  name: string
  /** Backend summary, e.g. "get_latest_telemetry: 12 row(s)". */
  summary: string
}

/** Token accounting reported in `meta.usage` (wire keys input/output). */
export interface AgentUsage {
  input: number
  output: number
}

export interface AgentAssistantMessage {
  id: string
  role: 'assistant'
  content: string
  toolCalls: AgentToolCall[]
  createdAt: string
}

export interface AgentChatResponse {
  conversationId: string
  message: AgentAssistantMessage
  usage: AgentUsage | null
}

export interface AgentConversationDeleted {
  deleted: boolean
  conversationId: string
}

export interface AgentConversationsDeleted {
  deleted: boolean
  count: number
}
