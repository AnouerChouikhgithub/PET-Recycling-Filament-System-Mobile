/**
 * Tests for lib/machineHonesty.ts — acks, faults, drafts and the setpoint
 * mismatch.
 *
 * The rules under test: every age is stated, a pending ack stops waiting after
 * the TTL, a missing fault code is never read as code 0, and a value the
 * operator typed but did not apply is called out.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import honesty from '../.test-build/lib/machineHonesty.js'

const {
  COMMAND_TTL_SECONDS,
  SENSOR_FAULT_VALUE_TEXT,
  describeDeviceAck,
  describeFault,
  hasSensorFault,
  isDraftDirty,
  setpointMismatch,
} = honesty

const NOW = new Date('2026-12-08T12:00:00.000Z').getTime()
const ago = (seconds) => new Date(NOW - seconds * 1000).toISOString()

test('a sample the backend flagged as a sensor fault is recognised', () => {
  assert.equal(hasSensorFault({ extra: { sensorFault: true } }), true)
  assert.equal(hasSensorFault({ extra: { sensorFault: false } }), false)
  assert.equal(hasSensorFault({ extra: null }), false)
  assert.equal(hasSensorFault(null), false)
  assert.match(SENSOR_FAULT_VALUE_TEXT, /sensor fault/)
})

test('a device ack always carries its age', () => {
  const ack = {
    command: 'setFan',
    value: 60,
    state: 'accepted',
    sentAt: ago(600),
    acknowledgedAt: ago(598),
  }
  const summary = describeDeviceAck(ack, NOW)
  assert.equal(summary.rejected, false)
  assert.match(summary.text, /setFan 60 accepted/)
  assert.match(summary.text, /9m ago/)
  assert.match(summary.text, /stale/)
})

test('a pending ack stops waiting once the TTL has passed', () => {
  const pending = {
    command: 'setMotorSpeed',
    value: 40,
    state: 'pending',
    sentAt: ago(COMMAND_TTL_SECONDS - 5),
    acknowledgedAt: null,
  }
  assert.match(describeDeviceAck(pending, NOW).text, /waiting for the device ack/)

  const expired = { ...pending, sentAt: ago(COMMAND_TTL_SECONDS + 5) }
  const summary = describeDeviceAck(expired, NOW)
  assert.equal(summary.stale, true)
  assert.match(summary.text, /expired/)
  assert.match(summary.text, /will not be answered/)
})

test('a rejected ack is shown as rejected and no cause is invented', () => {
  const summary = describeDeviceAck(
    {
      command: 'setTargetTemperature',
      value: 220,
      state: 'rejected',
      sentAt: ago(20),
      acknowledgedAt: ago(18),
    },
    NOW,
  )
  assert.equal(summary.rejected, true)
  assert.match(summary.text, /rejected/)
  assert.match(summary.text, /reason code is not exposed/)
})

test('no ack is stated, not faked', () => {
  const summary = describeDeviceAck(null, NOW)
  assert.equal(summary.rejected, false)
  assert.match(summary.text, /No command sent to the device yet/)
})

test('a missing fault code is not the same as code 0', () => {
  const missing = describeFault({ faultCode: null, fault: null })
  assert.equal(missing.state, 'not_reported')
  assert.equal(missing.code, null)
  assert.match(missing.meaning, /not the same as code 0/)

  const none = describeFault({
    faultCode: 0,
    fault: { code: 0, title: 'No fault', meaning: 'The device reports no fault.', safeUserActions: [] },
  })
  assert.equal(none.state, 'none')
  assert.equal(none.code, 0)
})

test('a reported fault uses the backend text and its actions', () => {
  const fault = describeFault({
    faultCode: 3,
    fault: {
      code: 3,
      title: 'Heater timeout',
      meaning: 'The barrel did not reach its setpoint in time.',
      safeUserActions: ['Let the machine cool down.'],
    },
  })
  assert.equal(fault.state, 'reported')
  assert.equal(fault.code, 3)
  assert.equal(fault.title, 'Heater timeout')
  assert.deepEqual(fault.actions, ['Let the machine cool down.'])
})

test('a code with no published name is shown as a number, never guessed', () => {
  const fault = describeFault({ faultCode: 6, fault: null })
  assert.equal(fault.state, 'unknown')
  assert.equal(fault.title, 'Fault code 6')
  assert.match(fault.meaning, /will not invent/)
})

test('a rejected thermistor reading is named without a fault code', () => {
  const fault = describeFault({ faultCode: null, fault: null, extra: { sensorFault: true } })
  assert.equal(fault.state, 'not_reported')
  assert.match(fault.title, /Thermistor/)
  assert.ok(fault.actions.length > 0)
})

test('a saved target that differs from the machine is a mismatch', () => {
  assert.equal(setpointMismatch(220, 220), null)
  assert.equal(setpointMismatch(220, 221), null, '1 °C is inside the tolerance')
  const mismatch = setpointMismatch(220, 245)
  assert.deepEqual(mismatch, { savedC: 220, reportedC: 245, deltaC: 25 })
  assert.equal(setpointMismatch(null, 245), null)
  assert.equal(setpointMismatch(220, null), null)
})

test('an edited value is dirty until it is applied', () => {
  assert.equal(isDraftDirty('60', 60), false)
  assert.equal(isDraftDirty(' 60 ', 60), false)
  assert.equal(isDraftDirty('61', 60), true)
  assert.equal(isDraftDirty('60', null), true)
  assert.equal(isDraftDirty('', 60), false, 'an empty field is not an edit')
})
