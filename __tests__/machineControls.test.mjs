/**
 * Tests for lib/machineControls.ts — the shared control ranges and the APPLY
 * patches.
 *
 * The rules under test: the ranges match the firmware and the web, and APPLY
 * sends the VALUE only — no heater start, no motor resume, and `setFan` versus
 * `setFanA` + `setFanB` is chosen by `fanLinked`.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import controls from '../.test-build/lib/machineControls.js'

const {
  FAN_MAX_PERCENT,
  FAN_MIN_PERCENT,
  MOTOR_SPEED_MAX_PERCENT,
  MOTOR_SPEED_MIN_PERCENT,
  TARGET_TEMPERATURE_MAX_C,
  TARGET_TEMPERATURE_MIN_C,
  linkedFanPatch,
  motorSpeedPatch,
  separateFanPatch,
  targetTemperaturePatch,
  validateFanPercent,
  validateMotorSpeed,
  validateTargetTemperature,
} = controls

test('the ranges are the shared contract values', () => {
  assert.equal(TARGET_TEMPERATURE_MIN_C, 20)
  assert.equal(TARGET_TEMPERATURE_MAX_C, 260)
  assert.equal(FAN_MIN_PERCENT, 0)
  assert.equal(FAN_MAX_PERCENT, 100)
  assert.equal(MOTOR_SPEED_MIN_PERCENT, 1)
  assert.equal(MOTOR_SPEED_MAX_PERCENT, 100)
})

test('a temperature between 20 and 260 °C is valid', () => {
  assert.deepEqual(validateTargetTemperature('245'), { ok: true, value: 245 })
  assert.deepEqual(validateTargetTemperature(' 20 '), { ok: true, value: 20 })
  assert.deepEqual(validateTargetTemperature('260'), { ok: true, value: 260 })
})

test('a temperature outside the range or not whole is rejected', () => {
  for (const raw of ['19', '261', '245.5', '']) {
    assert.equal(validateTargetTemperature(raw).ok, false, `${raw} must be rejected`)
  }
  assert.match(validateTargetTemperature('19').message, /between 20 and 260/)
})

test('fan duty is 0–100 % and a whole number', () => {
  assert.deepEqual(validateFanPercent('0'), { ok: true, value: 0 })
  assert.deepEqual(validateFanPercent('100'), { ok: true, value: 100 })
  for (const raw of ['-1', '101', '12.5', 'abc', '']) {
    assert.equal(validateFanPercent(raw).ok, false, `${raw} must be rejected`)
  }
})

test('a stepper speed starts at 1 % — the firmware rejects 0 %', () => {
  assert.deepEqual(validateMotorSpeed('1'), { ok: true, value: 1 })
  assert.deepEqual(validateMotorSpeed('100'), { ok: true, value: 100 })
  assert.equal(validateMotorSpeed('0').ok, false)
  assert.equal(validateMotorSpeed('101').ok, false)
  assert.match(validateMotorSpeed('0').message, /between 1 and 100/)
})

test('a non-numeric value is reported as a number problem, not a range problem', () => {
  const parsed = validateFanPercent('abc')
  assert.equal(parsed.ok, false)
  assert.match(parsed.message, /must be a number/)
})

test('one fan speed applies to both fans', () => {
  assert.deepEqual(linkedFanPatch(60), { fanLinked: true, fanPercent: 60 })
})

test('separate fan speeds carry fanLinked false and both values', () => {
  assert.deepEqual(separateFanPatch(40, 100), { fanLinked: false, fanAPercent: 40, fanBPercent: 100 })
})

test('APPLY never starts the heater and never resumes the motor', () => {
  assert.deepEqual(targetTemperaturePatch(220), { targetTemperatureC: 220 })
  assert.deepEqual(motorSpeedPatch(35), { motorSpeed: 35 })
  assert.equal('heaterOn' in targetTemperaturePatch(220), false)
  assert.equal('motorOn' in motorSpeedPatch(35), false)
})
