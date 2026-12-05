import type { MachineDashboardView, MachineTelemetry } from '../data/api'
import { describeTelemetryFreshness } from './telemetryFreshness'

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
 * still a real reading: the motor is stopped. This app exposes no speed control
 * today; the bound is declared here so an input cannot be added below 1 %.
 */
export const MOTOR_SPEED_COMMAND_PERCENT_MIN = 1

/**
 * The Mega drives the fans and accepts setFan (0–100 %), but the ESP32 gateway
 * publishes no fan channel. The applied speed can only be read on the Mega's
 * USB console, so it is never inferred here from a command or from fanState.
 */
export const FAN_SPEED_NOT_REPORTED_NOTE =
  'Fan speed is not reported by the gateway — the applied speed is unconfirmed'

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
  target: number | null
  status: 'nominal' | 'warning' | 'error'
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
  const tempStatus: SensorReading['status'] =
    temperature == null || temperatureTarget == null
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
      target: temperatureTarget,
      status: tempStatus,
      history: historyOf((telemetry) => telemetry.temperature),
      min: 0,
      max: 300,
    },
    {
      id: 'motor',
      label: 'Motor Speed',
      shortLabel: 'Motor',
      // Percent of full speed (contract); the gateway alone converts to steps/s.
      unit: '%',
      supported: true,
      note: null,
      value: value((telemetry) => telemetry.motorSpeed),
      target: null,
      status: 'nominal',
      history: historyOf((telemetry) => telemetry.motorSpeed),
      min: 0,
      max: MOTOR_SPEED_PERCENT_MAX,
    },
    {
      id: 'fan',
      label: 'Cooling Fan',
      shortLabel: 'Cooling',
      // The Mega applies setFan, but no fan channel is reported: this row must
      // never show a reading, a percentage or an "off" state.
      unit: '',
      supported: true,
      note: FAN_SPEED_NOT_REPORTED_NOTE,
      value: null,
      target: null,
      status: 'nominal',
      history: [],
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

  return [
    {
      key: 'heater',
      label: 'Heater',
      detail: t?.targetTemperature != null ? `Target ${Math.round(t.targetTemperature)}°C` : 'Not reported',
      supported: true,
      state: stateFor(t?.heaterState),
    },
    {
      key: 'motor',
      label: 'Extruder Motor',
      detail: t?.motorSpeed != null ? `${Math.round(t.motorSpeed)} % of full speed` : 'Not reported',
      supported: true,
      state: stateFor(t?.motorState),
    },
    {
      key: 'cooling',
      label: 'Cooling',
      detail: FAN_SPEED_NOT_REPORTED_NOTE,
      // No fan channel is published, so a command proves nothing about motion.
      supported: true,
      state: 'unknown',
    },
    {
      key: 'spooler',
      label: 'Spooler',
      detail: view.activeSession ? 'Session marked in progress' : 'No active session',
      // Session status does not prove physical spooler motion.
      supported: true,
      state: 'unknown',
    },
  ]
}
