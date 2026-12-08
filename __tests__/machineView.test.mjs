/**
 * Tests for lib/machineView.ts — the sensor/subsystem view models.
 *
 * The rule under test: a channel that was not reported, or whose sample is
 * stale, must stay null / "unknown". It is never rendered as a measured zero or
 * an inferred "off", and session status never proves physical spooler motion.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import view from '../.test-build/lib/machineView.js'

const {
  buildSensors,
  buildSubsystems,
  fanAPercentFrom,
  fanBPercentFrom,
  fanDutyFrom,
  fanPercentFrom,
  MOTOR_SPEED_COMMAND_PERCENT_MIN,
  MOTOR_SPEED_PERCENT_MAX,
  FAN_SPEED_NOT_REPORTED_NOTE,
  FAN_COMMANDED_NOTE,
} = view

const NOW = new Date('2026-11-10T12:00:00.000Z').getTime()
const ago = (seconds) => new Date(NOW - seconds * 1000).toISOString()

function telemetry(overrides = {}) {
  return {
    id: 't1',
    machineId: 'm1',
    temperature: null,
    targetTemperature: null,
    heaterState: null,
    motorState: null,
    motorSpeed: null,
    fanState: null,
    fanSpeed: null,
    fanSpeedA: null,
    fanSpeedB: null,
    faultCode: null,
    fault: null,
    filamentSpeed: null,
    filamentDiameter: null,
    energyConsumption: null,
    extra: null,
    recordedAt: ago(5),
    ...overrides,
  }
}

function dashboard({ telemetry: sample = telemetry(), recentTelemetry = [], status = 'idle', activeSession = null } = {}) {
  return {
    id: 'm1',
    name: 'M-01',
    identifier: 'M-01',
    status,
    reportedStatus: status,
    lastSeenAt: ago(5),
    secondsSinceLastSeen: 5,
    createdAt: ago(86_400),
    updatedAt: ago(5),
    owner: 'u1',
    telemetry: sample,
    activeSessionId: activeSession ? activeSession.id : null,
    activeSession,
    recentTelemetry,
    recyclingTotals: { records: 0, inputGrams: null, outputGrams: null },
  }
}

const sensor = (readings, id) => readings.find((reading) => reading.id === id)

test('an absent channel stays null — never a measured zero', () => {
  const readings = buildSensors(dashboard(), NOW)
  for (const reading of readings) {
    assert.equal(reading.value, null, `${reading.id} value must stay null`)
  }
  assert.equal(sensor(readings, 'temp').target, null)
  assert.equal(sensor(readings, 'motor').target, null)
  assert.equal(sensor(readings, 'fan').target, null)
})

test('the temperature target is the reported target, with no 195 °C fallback', () => {
  const readings = buildSensors(dashboard({ telemetry: telemetry({ temperature: 210 }) }), NOW)
  assert.equal(sensor(readings, 'temp').value, 210)
  assert.equal(sensor(readings, 'temp').target, null)
  assert.equal(sensor(readings, 'temp').status, 'nominal')
})

test('temperature status is derived from the reported target while heating', () => {
  const nominal = buildSensors(
    dashboard({ telemetry: telemetry({ temperature: 200, targetTemperature: 200, heaterState: true }) }),
    NOW,
  )
  assert.equal(sensor(nominal, 'temp').status, 'nominal')

  const warning = buildSensors(
    dashboard({ telemetry: telemetry({ temperature: 180, targetTemperature: 200, heaterState: true }) }),
    NOW,
  )
  assert.equal(sensor(warning, 'temp').status, 'warning')

  const error = buildSensors(
    dashboard({ telemetry: telemetry({ temperature: 150, targetTemperature: 200, heaterState: true }) }),
    NOW,
  )
  assert.equal(sensor(error, 'temp').status, 'error')
})

test('a cold barrel with the heater off is not judged off-target', () => {
  const readings = buildSensors(
    dashboard({ telemetry: telemetry({ temperature: 15, targetTemperature: 245, heaterState: false }) }),
    NOW,
  )
  assert.equal(sensor(readings, 'temp').value, 15)
  assert.equal(sensor(readings, 'temp').status, 'nominal')
})

test('an explicit zero or false is a real reading, not missing data', () => {
  const readings = buildSensors(
    dashboard({
      telemetry: telemetry({ temperature: 0, targetTemperature: 0, motorSpeed: 0, fanState: false, filamentSpeed: 0 }),
    }),
    NOW,
  )
  assert.equal(sensor(readings, 'temp').value, 0)
  assert.equal(sensor(readings, 'motor').value, 0)
  assert.equal(sensor(readings, 'feed').value, 0)
  assert.equal(sensor(readings, 'fan').value, null, 'no fan channel is reported, so fanState is never drawn as 0%')

  const withDuty = buildSensors(dashboard({ telemetry: telemetry({ fanSpeed: 0, fanState: false }) }), NOW)
  assert.equal(sensor(withDuty, 'fan').value, 0, 'a reported 0 % duty is a real reading')
})

test('a stale sample is treated as absent', () => {
  const readings = buildSensors(
    dashboard({
      status: 'extruding',
      telemetry: telemetry({ temperature: 210, motorSpeed: 40, fanState: true, filamentSpeed: 2, recordedAt: ago(121) }),
    }),
    NOW,
  )
  for (const reading of readings) {
    assert.equal(reading.value, null, `${reading.id} must not show a stale value`)
  }
})

test('history keeps only fresh, reported numeric samples', () => {
  const readings = buildSensors(
    dashboard({
      telemetry: telemetry({ temperature: 210 }),
      recentTelemetry: [
        telemetry({ recordedAt: ago(20), temperature: 205 }),
        telemetry({ recordedAt: ago(15), temperature: null }),
        telemetry({ recordedAt: ago(400), temperature: 199 }),
        telemetry({ recordedAt: ago(10), temperature: 209 }),
      ],
    }),
    NOW,
  )
  assert.deepEqual(sensor(readings, 'temp').history, [205, 209])
})

test('subsystems report unknown when a channel is absent', () => {
  const states = buildSubsystems(dashboard(), NOW)
  for (const subsystem of states) {
    assert.equal(subsystem.state, 'unknown', `${subsystem.key} must be unknown`)
  }
})

test('subsystems map an explicit fresh false to off and true to on', () => {
  const states = buildSubsystems(
    dashboard({
      status: 'extruding',
      telemetry: telemetry({ heaterState: true, motorState: false, fanState: true, targetTemperature: 200, motorSpeed: 42 }),
    }),
    NOW,
  )
  const byKey = Object.fromEntries(states.map((state) => [state.key, state]))
  assert.equal(byKey.heater.state, 'on')
  assert.equal(byKey.motor.state, 'off')
  assert.equal(byKey.cooling.supported, true)
  assert.equal(byKey.cooling.state, 'on', 'fanState is the reported output; the duty is a separate channel')
})

test('subsystems are unknown when the machine is offline or the sample is stale', () => {
  const offline = buildSubsystems(
    dashboard({ status: 'offline', telemetry: telemetry({ heaterState: true, motorState: true, fanState: true }) }),
    NOW,
  )
  assert.ok(offline.filter((state) => state.key !== 'spooler').every((state) => state.state === 'unknown'))

  const stale = buildSubsystems(
    dashboard({ telemetry: telemetry({ heaterState: true, motorState: true, fanState: true, recordedAt: ago(600) }) }),
    NOW,
  )
  assert.ok(stale.filter((state) => state.key !== 'spooler').every((state) => state.state === 'unknown'))
})

test('motor speed is a percentage of full speed — never steps/s', () => {
  const readings = buildSensors(dashboard({ telemetry: telemetry({ motorSpeed: 42 }) }), NOW)
  const motor = sensor(readings, 'motor')
  assert.equal(motor.unit, '%')
  assert.equal(motor.value, 42)
  assert.deepEqual([motor.min, motor.max], [0, MOTOR_SPEED_PERCENT_MAX])
  assert.doesNotMatch(`${motor.unit}${motor.value}`, /steps/i)
})

test('a speed command cannot start below 1 % — the firmware rejects 0 %', () => {
  assert.equal(MOTOR_SPEED_COMMAND_PERCENT_MIN, 1)
  assert.equal(MOTOR_SPEED_PERCENT_MAX, 100)
})

test('a reported fan duty is shown as a real percentage', () => {
  const readings = buildSensors(
    dashboard({
      status: 'extruding',
      telemetry: telemetry({ fanSpeed: 100, fanState: true, temperature: 200 }),
    }),
    NOW,
  )
  const fan = sensor(readings, 'fan')
  assert.equal(fan.supported, true)
  assert.equal(fan.value, 100)
  assert.equal(fan.unit, '%')
  assert.equal(fan.note, FAN_COMMANDED_NOTE)
  assert.match(fan.note, /no tachometer/)
  assert.doesNotMatch(fan.note, /spinning|running/i)
  assert.deepEqual([fan.min, fan.max], [0, 100])
})

test('fan history is built from the reported duty', () => {
  const readings = buildSensors(
    dashboard({
      telemetry: telemetry({ fanSpeed: 100 }),
      recentTelemetry: [
        telemetry({ recordedAt: ago(20), fanSpeed: 80 }),
        telemetry({ recordedAt: ago(15), fanSpeed: null }),
        telemetry({ recordedAt: ago(10), fanSpeed: 100 }),
      ],
    }),
    NOW,
  )
  assert.deepEqual(sensor(readings, 'fan').history, [80, 100])
})

test('the fan speed is never invented from fanState', () => {
  for (const fanState of [null, true, false]) {
    const readings = buildSensors(
      dashboard({ status: 'extruding', telemetry: telemetry({ fanState, temperature: 200 }) }),
      NOW,
    )
    const fan = sensor(readings, 'fan')
    assert.equal(fan.supported, true)
    assert.equal(fan.value, null, 'fanState is a boolean output, not a duty')
    assert.deepEqual(fan.history, [])
    assert.equal(fan.note, FAN_SPEED_NOT_REPORTED_NOTE)
  }
})

test('the legacy extra.fanPercent mirror is used when fanSpeed is absent', () => {
  const readings = buildSensors(dashboard({ telemetry: telemetry({ extra: { fanPercent: 65 } }) }), NOW)
  assert.equal(sensor(readings, 'fan').value, 65)
  assert.equal(fanPercentFrom(telemetry({ extra: { fanPercent: 65 } })), 65)
})

test('an out-of-range or non-numeric fan duty is not reported, never clamped', () => {
  for (const fanSpeed of [101, -1, '100', null, undefined]) {
    assert.equal(fanPercentFrom(telemetry({ fanSpeed })), null, `fanSpeed ${fanSpeed} must be rejected`)
  }
  assert.equal(fanPercentFrom(telemetry({ fanSpeed: 150, extra: { fanPercent: 150 } })), null)
})

test('the cooling subsystem reports the commanded duty and never claims rotation', () => {
  const cooling = buildSubsystems(
    dashboard({ status: 'extruding', telemetry: telemetry({ fanState: true, fanSpeed: 100 }) }),
    NOW,
  ).find((state) => state.key === 'cooling')
  assert.equal(cooling.supported, true)
  assert.equal(cooling.state, 'on')
  assert.match(cooling.detail, /100 % commanded/)
  assert.match(cooling.detail, /no tachometer/)

  const unreported = buildSubsystems(
    dashboard({ status: 'extruding', telemetry: telemetry({ fanState: true }) }),
    NOW,
  ).find((state) => state.key === 'cooling')
  assert.equal(unreported.detail, FAN_SPEED_NOT_REPORTED_NOTE)
})

test('fan A and fan B are read from their own channels; the combined duty is their max', () => {
  const sample = telemetry({ fanSpeedA: 40, fanSpeedB: 100 })
  assert.equal(fanAPercentFrom(sample), 40)
  assert.equal(fanBPercentFrom(sample), 100)
  assert.deepEqual(fanDutyFrom(sample), { a: 40, b: 100, max: 100 })
  assert.equal(fanPercentFrom(sample), 100, 'fanSpeed = max(A, B) in the contract')

  const readings = buildSensors(dashboard({ status: 'extruding', telemetry: sample }), NOW)
  assert.equal(sensor(readings, 'fan').value, 100)
  assert.match(sensor(readings, 'fan').note, /A 40 % · B 100 %/)
})

test('one reported fan channel is not invented for the other', () => {
  assert.deepEqual(fanDutyFrom(telemetry({ fanSpeedA: 60 })), { a: 60, b: null, max: 60 })
  assert.deepEqual(fanDutyFrom(telemetry({ fanSpeedB: 0 })), { a: null, b: 0, max: 0 })
  assert.deepEqual(fanDutyFrom(telemetry({})), { a: null, b: null, max: null })
  assert.equal(fanAPercentFrom(telemetry({ fanSpeedA: 101 })), null, 'out of range is not clamped')
})

test('separate fan duties are stated per fan in the cooling tile', () => {
  const cooling = buildSubsystems(
    dashboard({ status: 'extruding', telemetry: telemetry({ fanState: true, fanSpeedA: 40, fanSpeedB: 100 }) }),
    NOW,
  ).find((state) => state.key === 'cooling')
  assert.match(cooling.detail, /A 40 % · B 100 % commanded/)
  assert.match(cooling.detail, /no tachometer/)
})

test('a rejected thermistor reading is a sensor fault, never a number', () => {
  const readings = buildSensors(
    dashboard({ telemetry: telemetry({ temperature: null, targetTemperature: 245, heaterState: true, extra: { sensorFault: true } }) }),
    NOW,
  )
  const temp = sensor(readings, 'temp')
  assert.equal(temp.value, null)
  assert.equal(temp.valueText, 'Not reported — sensor fault')
  assert.equal(temp.statusLabel, 'Sensor fault')
  assert.equal(temp.statusTone, 'danger')
  assert.equal(temp.status, 'error')
})

test('the stepper and fan badges say commanded, not nominal or running', () => {
  const readings = buildSensors(
    dashboard({ telemetry: telemetry({ motorSpeed: 42, fanSpeed: 100 }) }),
    NOW,
  )
  assert.equal(sensor(readings, 'motor').statusLabel, 'Commanded')
  assert.equal(sensor(readings, 'fan').statusLabel, 'Commanded')
  assert.match(sensor(readings, 'motor').label, /commanded/i)
  assert.match(sensor(readings, 'fan').label, /commanded/i)

  const motor = buildSubsystems(
    dashboard({ status: 'extruding', telemetry: telemetry({ motorState: true, motorSpeed: 42 }) }),
    NOW,
  ).find((state) => state.key === 'motor')
  assert.equal(motor.stateLabel, 'Commanded on')
  assert.match(motor.detail, /no feedback/)
})

test('the spooler is never claimed on from session status alone', () => {
  const activeSession = {
    id: 's1',
    machineId: 'm1',
    operator: 'anouer',
    startedAt: ago(600),
    endedAt: null,
    status: 'in_progress',
    materialInput: 500,
    materialOutput: null,
    durationMinutes: null,
    notes: null,
  }
  const states = buildSubsystems(dashboard({ status: 'extruding', activeSession }), NOW)
  const spooler = states.find((state) => state.key === 'spooler')
  assert.equal(spooler.state, 'unknown')
  assert.match(spooler.detail, /No spooler telemetry reported/)
})
