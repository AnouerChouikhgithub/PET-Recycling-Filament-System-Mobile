import type { MachineDashboardView, MachineTelemetry } from '../data/api'
import { describeTelemetryFreshness } from './telemetryFreshness'
import { SENSOR_FAULT_VALUE_TEXT, hasSensorFault } from './machineHonesty'

/**
 * Motor speed is a PERCENTAGE of full speed, 0–100 — identical in the backend,
 * web, mobile and firmware contracts. 100 % = 2500 steps/s and ONLY the ESP32
 * gateway converts a percentage into steps, so this app never converts and never
 * displays steps/s.
 */
export const MOTOR_SPEED_PERCENT_MAX = 100

/**
 * A speed COMMAND of 0 % is rejected by the firmware (use `stop`/`pause`
 * instead), so any speed input starts at 1. A reported telemetry value of 0 is
 * still a real reading: the motor is stopped.
 */
export const MOTOR_SPEED_COMMAND_PERCENT_MIN = 1

/**
 * The applied fan duty, in percent 0–100.
 *
 * `fanSpeedA` / `fanSpeedB` are the first-class channels (the Mega's T frame,
 * published by the gateway and stored by the backend). `fanSpeed` is the
 * contract's combined value, max(A, B). For one release the gateway also
 * mirrored the combined value into `extra.fanPercent`, so that is the last
 * fallback for samples written before the channel existed.
 *
 * An absent, out-of-range or non-numeric value means "not reported" — never
 * 0 %, and never a value inferred from `fanState`.
 */
export const FAN_EXTRA_KEY = 'fanPercent'

function normaliseFanPercent(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  if (raw < 0 || raw > 100) return null
  return Math.round(raw)
}

function extraFanPercent(telemetry: MachineTelemetry | null | undefined, key: string): number | null {
  const extra = telemetry?.extra
  if (extra === null || extra === undefined || typeof extra !== 'object') return null
  return normaliseFanPercent((extra as Record<string, unknown>)[key])
}

/** Applied duty the Mega reports for fan A; null = not reported. */
export function fanAPercentFrom(telemetry: MachineTelemetry | null | undefined): number | null {
  return normaliseFanPercent(telemetry?.fanSpeedA)
}

/** Applied duty the Mega reports for fan B; null = not reported. */
export function fanBPercentFrom(telemetry: MachineTelemetry | null | undefined): number | null {
  return normaliseFanPercent(telemetry?.fanSpeedB)
}

export interface FanDuty {
  /** Applied duty of fan A; null = not reported. */
  a: number | null
  /** Applied duty of fan B; null = not reported. */
  b: number | null
  /** The contract's combined duty: max(A, B); null = not reported. */
  max: number | null
}

/**
 * Read the two fan channels. The combined `fanSpeed` is never preferred over
 * the separate channels the machine reported, and no channel is zero-filled.
 */
export function fanDutyFrom(telemetry: MachineTelemetry | null | undefined): FanDuty {
  if (!telemetry) return { a: null, b: null, max: null }

  const a = fanAPercentFrom(telemetry)
  const b = fanBPercentFrom(telemetry)
  const separate = a !== null || b !== null ? Math.max(a ?? -1, b ?? -1) : null

  const max = separate !== null
    ? separate
    : (normaliseFanPercent(telemetry.fanSpeed) ?? extraFanPercent(telemetry, FAN_EXTRA_KEY))

  return { a, b, max }
}

/** Combined applied duty (max of the reported fans); null = not reported. */
export function fanPercentFrom(telemetry: MachineTelemetry | null | undefined): number | null {
  return fanDutyFrom(telemetry).max
}

/** Shown when the sample carries no fan duty at all. */
export const FAN_SPEED_NOT_REPORTED_NOTE =
  'Fan duty is not reported — the applied speed is unconfirmed'

/** "Commanded duty · no tachometer, rotation not confirmed" — never "spinning". */
export const FAN_COMMANDED_NOTE = 'Commanded duty — no tachometer, rotation not confirmed'

export interface SensorReading {
  id: 'temp' | 'motor' | 'fan' | 'feed'
  label: string
  shortLabel: string
  unit: string
  /** false: the machine has no hardware source for this channel. */
  supported: boolean
  /** Why a channel is unsupported; shown instead of a reading. */
  note: string | null
  /** null means absent or stale, never a fabricated zero. */
  value: number | null
  /** Text shown instead of a number (e.g. a rejected thermistor reading). */
  valueText?: string
  target: number | null
  status: 'nominal' | 'warning' | 'error'
  /** Badge text override for a commanded (open-loop) channel. */
  statusLabel?: string
  statusTone?: 'success' | 'warning' | 'danger' | 'neutral'
  history: number[]
  min: number
  max: number
  decimals?: number
}

export interface Subsystem {
  key: 'heater' | 'motor' | 'cooling' | 'spooler'
  label: string
  detail: string
  /** false: the hardware cannot drive this subsystem (explained in `detail`). */
  supported: boolean
  /** unknown means absent or stale; only an explicit fresh false is off. */
  state: 'on' | 'off' | 'fault' | 'unknown'
  /** Badge text override (e.g. "Commanded on" for an open-loop output). */
  stateLabel?: string
}

const deviation = (value: number, ref: number) => Math.abs(value - ref) / Math.max(1, Math.abs(ref))

export function buildSensors(view: MachineDashboardView, now = Date.now()): SensorReading[] {
  const sample = view.telemetry
  const freshSample = sample !== null
    && describeTelemetryFreshness(sample.recordedAt, now).label === 'fresh'
    ? sample
    : null
  const value = <T,>(pick: (telemetry: MachineTelemetry) => T | null): T | null =>
    freshSample ? pick(freshSample) : null
  const historyOf = (pick: (telemetry: MachineTelemetry) => number | null): number[] =>
    view.recentTelemetry
      .filter((telemetry) => describeTelemetryFreshness(telemetry.recordedAt, now).label === 'fresh')
      .map(pick)
      .filter((entry): entry is number => entry !== null)
      .slice(-24)

  const temperature = value((telemetry) => telemetry.temperature)
  const temperatureTarget = value((telemetry) => telemetry.targetTemperature)
  const duty = freshSample ? fanDutyFrom(freshSample) : { a: null, b: null, max: null }
  const fanPercent = duty.max
  // The backend nulls the temperature when the Mega sends its open/shorted
  // sentinel and flags extra.sensorFault: the reading is missing because the
  // probe is unusable, not because the channel does not exist.
  const sensorFault = freshSample !== null && hasSensorFault(freshSample)
  // A deviation only means something while the heater is COMMANDED on: a cold
  // barrel with the heater off is not drifting from a setpoint nobody drives.
  const heaterCommanded = value((telemetry) => telemetry.heaterState) === true
  const tempStatus: SensorReading['status'] =
    !heaterCommanded || temperature == null || temperatureTarget == null
      ? 'nominal'
      : deviation(temperature, temperatureTarget) > 0.18
        ? 'error'
        : deviation(temperature, temperatureTarget) > 0.09
          ? 'warning'
          : 'nominal'

  return [
    {
      id: 'temp',
      label: 'Extruder Temp',
      shortLabel: 'Extruder',
      unit: '°C',
      supported: true,
      note: null,
      value: temperature,
      // A rejected reading is labelled as such; never as a number.
      valueText: sensorFault ? SENSOR_FAULT_VALUE_TEXT : undefined,
      target: temperatureTarget,
      status: sensorFault ? 'error' : tempStatus,
      // With the heater off there is no "nominal/drifting" judgement to make.
      statusLabel: sensorFault
        ? 'Sensor fault'
        : freshSample == null || heaterCommanded
          ? undefined
          : 'Heater off',
      statusTone: sensorFault ? 'danger' : 'neutral',
      history: historyOf((telemetry) => telemetry.temperature),
      min: 0,
      max: 300,
    },
    {
      id: 'motor',
      // The A4988 driver is OPEN LOOP: the Mega reports the step rate it
      // commands. There is no encoder, no coil-current sense and no
      // motor-present signal, so "the motor is turning" is not observable here.
      label: 'Stepper rate (commanded)',
      shortLabel: 'Motor',
      unit: '%',
      supported: true,
      note: null,
      value: value((telemetry) => telemetry.motorSpeed),
      target: null,
      status: 'nominal',
      statusLabel: value((telemetry) => telemetry.motorSpeed) == null ? undefined : 'Commanded',
      statusTone: 'neutral',
      history: historyOf((telemetry) => telemetry.motorSpeed),
      min: 0,
      max: MOTOR_SPEED_PERCENT_MAX,
    },
    {
      id: 'fan',
      label: 'Cooling fans (commanded)',
      shortLabel: 'Cooling',
      // The COMMANDED duty the Mega applied after its safety floor. The fans
      // have no tachometer, so this proves the duty, not that they spin.
      unit: '%',
      supported: true,
      note: fanPercent == null
        ? FAN_SPEED_NOT_REPORTED_NOTE
        : duty.a !== null && duty.b !== null && duty.a !== duty.b
          ? `Commanded A ${duty.a} % · B ${duty.b} % — no tachometer, rotation not confirmed`
          : FAN_COMMANDED_NOTE,
      value: fanPercent,
      target: null,
      status: 'nominal',
      statusLabel: fanPercent == null ? undefined : 'Commanded',
      statusTone: 'neutral',
      history: historyOf((telemetry) => fanPercentFrom(telemetry)),
      min: 0,
      max: 100,
    },
    {
      id: 'feed',
      label: 'Feed Rate',
      shortLabel: 'Feed',
      unit: 'mm/s',
      supported: true,
      note: null,
      value: value((telemetry) => telemetry.filamentSpeed),
      target: null,
      status: 'nominal',
      history: historyOf((telemetry) => telemetry.filamentSpeed),
      min: 0,
      max: 6,
      decimals: 1,
    },
  ]
}

export function buildSubsystems(view: MachineDashboardView, now = Date.now()): Subsystem[] {
  const sample = view.telemetry
  const freshSample = view.status !== 'offline'
    && sample !== null
    && describeTelemetryFreshness(sample.recordedAt, now).label === 'fresh'
    ? sample
    : null
  const stateFor = (reported: boolean | null | undefined): Subsystem['state'] =>
    freshSample === null || reported == null ? 'unknown' : reported ? 'on' : 'off'
  const t = freshSample
  const duty = fanDutyFrom(t)
  // Every Mega fault code is thermal/sensor-related, and a latched fault forces
  // the heater off. Without a fault code on the wire the heater is the only
  // output that can be attributed honestly.
  const faultLatched = view.status === 'error' && freshSample !== null
  const sensorFault = t !== null && hasSensorFault(t)
  const motorState = stateFor(t?.motorState)

  return [
    {
      key: 'heater',
      label: 'Heater',
      detail: t == null
        ? 'No fresh telemetry'
        : faultLatched
          ? sensorFault
            ? 'Sensor fault — no valid reading; heater off'
            : 'Fault latched — heater off until cleared'
          : t.targetTemperature != null
            ? `Target ${Math.round(t.targetTemperature)}°C`
            : 'Not reported',
      supported: true,
      state: faultLatched ? 'fault' : stateFor(t?.heaterState),
      stateLabel: faultLatched ? 'Fault latched' : undefined,
    },
    {
      key: 'motor',
      label: 'Extruder Motor',
      detail: t == null
        ? 'No fresh telemetry'
        : t.motorSpeed != null
          ? `${Math.round(t.motorSpeed)} % commanded · open-loop, no feedback`
          : 'Commanded rate not reported',
      supported: true,
      state: motorState,
      stateLabel:
        motorState === 'unknown' ? undefined : motorState === 'on' ? 'Commanded on' : 'Commanded off',
    },
    {
      key: 'cooling',
      label: 'Cooling',
      // The duty comes from telemetry only, never from a command this app sent.
      detail: t == null
        ? 'No fresh telemetry'
        : duty.max == null
          ? FAN_SPEED_NOT_REPORTED_NOTE
          : duty.a !== null && duty.b !== null && duty.a !== duty.b
            ? `A ${duty.a} % · B ${duty.b} % commanded · no tachometer, rotation not confirmed`
            : `${duty.max} % commanded · no tachometer, rotation not confirmed`,
      supported: true,
      state: stateFor(t?.fanState),
    },
    {
      key: 'spooler',
      label: 'Spooler',
      detail: 'No spooler telemetry reported',
      // Session status does not prove physical spooler motion.
      supported: true,
      state: 'unknown',
    },
  ]
}
