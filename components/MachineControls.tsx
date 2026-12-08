/**
 * Hardware controls — the three cards shared with the web (Cooling fans,
 * Stepper motor, Temperature target).
 *
 * Contract: APPLY sends the VALUE only. A target temperature never starts the
 * heater, a motor speed never resumes the motor, and the fans send `setFan`
 * when one speed applies to both, or `setFanA` + `setFanB` when it does not.
 *
 * Everything shown next to a card comes from the backend's saved state, the
 * machine's telemetry and the stored device ack. Nothing is drawn from a tap:
 * "sent" is never shown as "applied".
 */
import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'

import { useMachine } from '../contexts/MachineContext'
import { useTheme } from '../contexts/ThemeContext'
import { useToast } from '../contexts/ToastContext'
import { timeAgo } from '../lib/format'
import { describeDeviceAck, isDraftDirty, setpointMismatch } from '../lib/machineHonesty'
import {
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
} from '../lib/machineControls'
import type { MachineControlDispatch, MachineControlsPatch } from '../data/api'
import { radius, spacing } from '../theme/tokens'
import { AppButton, Badge, Card, CardHead } from './ui'
import { CheckCircleIcon, CpuIcon, FanIcon, ThermometerIcon, WarningIcon } from './icons'
import type { AppTheme } from '../theme/tokens'

/* --------------------------------------------------------------------------- */

/**
 * A text field that follows the SAVED value until the operator types in it.
 *
 * Without this, the 3 s controls refresh would erase a value that is still
 * being typed. An empty field or the previously saved number counts as
 * untouched and follows the backend; anything else is the operator's draft.
 */
function useDraft(saved: number | null | undefined): [string, (text: string) => void] {
  const [text, setText] = useState(saved == null ? '' : String(saved))
  const previous = useRef<number | null>(saved ?? null)

  useEffect(() => {
    const prev = previous.current
    setText((current) => {
      const trimmed = current.trim()
      const untouched = trimmed === '' || (prev !== null && trimmed === String(prev))
      return untouched ? (saved == null ? '' : String(saved)) : current
    })
    previous.current = saved ?? null
  }, [saved])

  return [text, setText]
}

/** The checkbox is a display choice until Apply sends `fanLinked` with the values. */
function useLinkedDraft(saved: boolean): [boolean, (next: boolean) => void] {
  const [linked, setLinked] = useState(saved)
  const previous = useRef(saved)

  useEffect(() => {
    if (previous.current !== saved) setLinked(saved)
    previous.current = saved
  }, [saved])

  return [linked, setLinked]
}

function announceDispatch(
  dispatch: MachineControlDispatch | null,
): { tone: 'success' | 'info' | 'error'; title: string; detail: string } {
  if (!dispatch || dispatch.state === 'unchanged') {
    return {
      tone: 'info',
      title: 'Saved — no command sent',
      detail:
        "The value was stored, but nothing was published: this change does not map to a command in the machine's current state.",
    }
  }
  if (dispatch.state === 'offline') {
    return {
      tone: 'info',
      title: 'Saved — machine offline',
      detail: 'The value is stored but nothing was published. Apply it again while the machine is reachable.',
    }
  }
  if (dispatch.state === 'sent') {
    return {
      tone: 'success',
      title: 'Command sent',
      detail: `${dispatch.commands.map((step) => step.command).join(', ')} published to the broker. The applied values update only after the device reports telemetry.`,
    }
  }
  const failed = dispatch.commands.filter((step) => step.state !== 'sent')
  return {
    tone: 'error',
    title: 'Saved, but a command failed',
    detail: failed.map((step) => `${step.command}: ${step.error ?? step.state}`).join(' · '),
  }
}

/* --------------------------------------------------------------------------- */

export function MachineControlsSection() {
  const { theme } = useTheme()
  const { controls, controlsSaving, controlsError, saveControls, refreshControls } = useMachine()
  const toast = useToast()

  const savedLinked = controls?.fanLinked !== false
  const [linked, setLinked] = useLinkedDraft(savedLinked)

  const [fanText, setFanText] = useDraft(savedLinked ? controls?.fanPercent : null)
  const [fanAText, setFanAText] = useDraft(controls?.fanAPercent)
  const [fanBText, setFanBText] = useDraft(controls?.fanBPercent)
  const [speedText, setSpeedText] = useDraft(controls?.motorSpeed)
  const [targetText, setTargetText] = useDraft(controls?.targetTemperatureC)

  const [fanError, setFanError] = useState<string | null>(null)
  const [fanAError, setFanAError] = useState<string | null>(null)
  const [fanBError, setFanBError] = useState<string | null>(null)
  const [speedError, setSpeedError] = useState<string | null>(null)
  const [targetError, setTargetError] = useState<string | null>(null)
  const [pending, setPending] = useState<'fan' | 'motor' | 'target' | null>(null)

  const busy = controlsSaving || pending !== null || controls === null

  /* -------- derived, never invented -------- */
  const applied = controls?.applied ?? null
  const appliedAt = applied?.sampledAt ? ` · ${timeAgo(applied.sampledAt)}` : ''
  const ack = (command: 'setFan' | 'setFanA' | 'setFanB' | 'setMotorSpeed' | 'setTargetTemperature') =>
    describeDeviceAck((controls?.acks ?? {})[command] ?? null)

  const fanModeDirty = linked !== savedLinked
  const fanDirty =
    fanModeDirty ||
    (linked
      ? isDraftDirty(fanText, controls?.fanPercent)
      : isDraftDirty(fanAText, controls?.fanAPercent) || isDraftDirty(fanBText, controls?.fanBPercent))
  const speedDirty = isDraftDirty(speedText, controls?.motorSpeed)
  const targetDirty = isDraftDirty(targetText, controls?.targetTemperatureC)
  const mismatch = setpointMismatch(
    controls?.targetTemperatureC ?? null,
    applied?.targetTemperatureC ?? null,
  )

  const run = async (kind: 'fan' | 'motor' | 'target', patch: MachineControlsPatch): Promise<void> => {
    setPending(kind)
    try {
      const next = announceDispatch((await saveControls(patch)).dispatch)
      toast.push(next.tone, next.title, next.detail)
    } catch (err) {
      toast.push('error', 'Control not saved', (err as Error).message)
    } finally {
      setPending(null)
    }
  }

  const applyFan = async (): Promise<void> => {
    if (linked) {
      const parsed = validateFanPercent(fanText)
      if (!parsed.ok) {
        setFanError(parsed.message)
        return
      }
      setFanError(null)
      await run('fan', linkedFanPatch(parsed.value))
      return
    }

    const a = validateFanPercent(fanAText)
    const b = validateFanPercent(fanBText)
    setFanAError(a.ok ? null : `Fan A — ${a.message}`)
    setFanBError(b.ok ? null : `Fan B — ${b.message}`)
    if (!a.ok || !b.ok) return
    await run('fan', separateFanPatch(a.value, b.value))
  }

  const applySpeed = async (): Promise<void> => {
    const parsed = validateMotorSpeed(speedText)
    if (!parsed.ok) {
      setSpeedError(parsed.message)
      return
    }
    setSpeedError(null)
    await run('motor', motorSpeedPatch(parsed.value))
  }

  const applyTarget = async (): Promise<void> => {
    const parsed = validateTargetTemperature(targetText)
    if (!parsed.ok) {
      setTargetError(parsed.message)
      return
    }
    setTargetError(null)
    await run('target', targetTemperaturePatch(parsed.value))
  }

  /** One speed for both fans: seed the single field from the saved A/B pair. */
  const toggleLinked = (next: boolean): void => {
    if (busy || next === linked) return
    setFanError(null)
    setFanAError(null)
    setFanBError(null)
    if (!next) {
      const seed = controls?.fanPercent ?? null
      if (seed !== null) {
        if (fanAText.trim() === '') setFanAText(String(seed))
        if (fanBText.trim() === '') setFanBText(String(seed))
      }
    } else if (fanText.trim() === '') {
      const seed = controls?.fanAPercent ?? controls?.fanBPercent ?? null
      if (seed !== null) setFanText(String(seed))
    }
    setLinked(next)
  }

  const savedFanText =
    controls == null
      ? 'Saved: not loaded'
      : controls.fanLinked === false
        ? `Saved: A ${controls.fanAPercent ?? '—'} % · B ${controls.fanBPercent ?? '—'} %`
        : `Saved: ${controls.fanOn ? 'on' : 'off'}${controls.fanPercent != null ? ` · ${controls.fanPercent} %` : ''}`

  const fanAckText = linked
    ? ack('setFan').text
    : `${ack('setFanA').text} ${ack('setFanB').text}`
  const fanRejected = linked
    ? ack('setFan').rejected
    : ack('setFanA').rejected || ack('setFanB').rejected

  return (
    <Card>
      <CardHead
        icon={<CpuIcon size={15} color={theme.text3} />}
        title="Controls"
        action={<Badge tone="neutral">Apply sends the value only</Badge>}
      />

      <View style={{ padding: spacing.lg, paddingTop: 10, gap: spacing.lg }}>
        {controlsError && (
          <View style={{ gap: 8 }}>
            <Notice tone="danger" text={`Saved controls did not load: ${controlsError}`} />
            <View style={{ flexDirection: 'row' }}>
              <AppButton size="sm" variant="secondary" onPress={refreshControls}>
                Retry
              </AppButton>
            </View>
          </View>
        )}

        {/* ---------------- Cooling fans ---------------- */}
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <FanIcon size={16} color={theme.text3} />
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: theme.text }}>Cooling fans</Text>
          </View>
          <Text style={{ fontSize: 12, color: theme.text2 }}>{savedFanText}</Text>

          <Checkbox checked={linked} label="Speed applies to both fans" onChange={toggleLinked} />

          {linked ? (
            <Field
              theme={theme}
              label="Fan speed (%)"
              value={fanText}
              onChangeText={setFanText}
              placeholder={`${FAN_MIN_PERCENT}–${FAN_MAX_PERCENT}`}
              min={FAN_MIN_PERCENT}
              max={FAN_MAX_PERCENT}
              error={fanError}
            />
          ) : (
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Field
                  theme={theme}
                  label="Fan A (%)"
                  value={fanAText}
                  onChangeText={setFanAText}
                  placeholder={`${FAN_MIN_PERCENT}–${FAN_MAX_PERCENT}`}
                  min={FAN_MIN_PERCENT}
                  max={FAN_MAX_PERCENT}
                  error={fanAError}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  theme={theme}
                  label="Fan B (%)"
                  value={fanBText}
                  onChangeText={setFanBText}
                  placeholder={`${FAN_MIN_PERCENT}–${FAN_MAX_PERCENT}`}
                  min={FAN_MIN_PERCENT}
                  max={FAN_MAX_PERCENT}
                  error={fanBError}
                />
              </View>
            </View>
          )}

          {fanDirty && (
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.warning }}>
              {linked
                ? `Edited — not applied. Press Apply to send ${fanText.trim() || '—'} % to both fans.`
                : `Edited — not applied. Press Apply to send A ${fanAText.trim() || '—'} % · B ${fanBText.trim() || '—'} %.`}
            </Text>
          )}

          <AppButton size="sm" onPress={() => void applyFan()} disabled={busy}>
            {pending === 'fan' ? 'Saving…' : 'Apply fan speed'}
          </AppButton>

          <View style={{ gap: 3 }}>
            {linked ? (
              <AppliedLine
                theme={theme}
                label="Commanded duty at the Mega"
                value={applied?.fanPercent == null ? null : `${applied.fanPercent} %`}
                age={applied?.fanPercent == null ? '' : appliedAt}
              />
            ) : (
              <>
                <AppliedLine
                  theme={theme}
                  label="Commanded duty A"
                  value={applied?.fanAPercent == null ? null : `${applied.fanAPercent} %`}
                  age={applied?.fanAPercent == null ? '' : appliedAt}
                />
                <AppliedLine
                  theme={theme}
                  label="Commanded duty B"
                  value={applied?.fanBPercent == null ? null : `${applied.fanBPercent} %`}
                  age={applied?.fanBPercent == null ? '' : appliedAt}
                />
              </>
            )}
            <Text style={{ fontSize: 12, lineHeight: 17, color: theme.text2 }}>
              The fans have no tachometer: this is the duty the Mega commands, not proof that they
              spin. The firmware keeps a floor while the machine is hot or not idle, so the applied
              duty can differ from the saved one.
            </Text>
            <AckLine theme={theme} text={fanAckText} rejected={fanRejected} />
          </View>
        </View>

        <View style={[styles.rule, { borderTopColor: theme.border }]} />

        {/* ---------------- Stepper motor ---------------- */}
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <CpuIcon size={16} color={theme.text3} />
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: theme.text }}>Stepper motor</Text>
          </View>
          <Text style={{ fontSize: 12, color: theme.text2 }}>
            {controls == null
              ? 'Saved: not loaded'
              : `${controls.motorOn ? 'Saved: on (commanded)' : 'Saved: off'}${controls.motorSpeed != null ? ` · ${controls.motorSpeed} %` : ''}`}
          </Text>

          <Field
            theme={theme}
            label="Speed (% of full rate)"
            value={speedText}
            onChangeText={setSpeedText}
            placeholder={`${MOTOR_SPEED_MIN_PERCENT}–${MOTOR_SPEED_MAX_PERCENT}`}
            min={MOTOR_SPEED_MIN_PERCENT}
            max={MOTOR_SPEED_MAX_PERCENT}
            error={speedError}
          />

          {speedDirty && (
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.warning }}>
              {`Edited — not applied. Press Apply to send ${speedText.trim() || '—'} %.`}
            </Text>
          )}

          <AppButton size="sm" onPress={() => void applySpeed()} disabled={busy}>
            {pending === 'motor' ? 'Saving…' : 'Apply stepper speed'}
          </AppButton>

          <View style={{ gap: 3 }}>
            <AppliedLine
              theme={theme}
              label="Commanded rate at the Mega"
              value={applied?.motorPercent == null ? null : `${applied.motorPercent} %`}
              age={applied?.motorPercent == null ? '' : appliedAt}
            />
            <Text style={{ fontSize: 12, lineHeight: 17, color: theme.text2 }}>
              Open-loop A4988 with no encoder: this is the step rate the Mega is commanding, not a
              measured speed. A stalled, slipping or disconnected motor reads the same here.
            </Text>
            <AckLine theme={theme} text={ack('setMotorSpeed').text} rejected={ack('setMotorSpeed').rejected} />
          </View>
        </View>

        <View style={[styles.rule, { borderTopColor: theme.border }]} />

        {/* ---------------- Temperature target ---------------- */}
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ThermometerIcon size={16} color={theme.text3} />
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: theme.text }}>
              Temperature target
            </Text>
          </View>
          <Text style={{ fontSize: 12, color: theme.text2 }}>
            {controls?.targetTemperatureC != null
              ? `Saved: ${controls.targetTemperatureC} °C`
              : 'No target saved'}
            {controls ? (controls.heaterOn ? ' · heater on' : ' · heater off') : ''}
          </Text>

          <Field
            theme={theme}
            label="Target (°C)"
            value={targetText}
            onChangeText={setTargetText}
            placeholder={`${TARGET_TEMPERATURE_MIN_C}–${TARGET_TEMPERATURE_MAX_C}`}
            min={TARGET_TEMPERATURE_MIN_C}
            max={TARGET_TEMPERATURE_MAX_C}
            error={targetError}
          />

          {targetDirty && (
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.warning }}>
              {`Edited — not applied. Press Apply to send ${targetText.trim() || '—'} °C.`}
            </Text>
          )}

          <AppButton size="sm" onPress={() => void applyTarget()} disabled={busy}>
            {pending === 'target' ? 'Saving…' : 'Apply temperature target'}
          </AppButton>

          {mismatch && (
            <Notice
              tone="warning"
              text={`Saved ${mismatch.savedC} °C, but the machine reports ${mismatch.reportedC} °C. A Mega restart resets its target to the default 245 °C — press Apply to send it again.`}
            />
          )}

          <View style={{ gap: 3 }}>
            <AppliedLine
              theme={theme}
              label="Reads / reported target"
              value={
                applied?.temperatureC == null
                  ? null
                  : `${applied.temperatureC} °C / ${
                      applied.targetTemperatureC == null
                        ? 'target not reported'
                        : `${applied.targetTemperatureC} °C`
                    }`
              }
              age={applied?.temperatureC == null ? '' : appliedAt}
            />
            <Text style={{ fontSize: 12, lineHeight: 17, color: theme.text2 }}>
              Apply sends the setpoint only. It does not switch the heater on.
            </Text>
            <AckLine
              theme={theme}
              text={ack('setTargetTemperature').text}
              rejected={ack('setTargetTemperature').rejected}
            />
          </View>
        </View>
      </View>
    </Card>
  )
}

/* --------------------------------------------------------------------------- */

function AppliedLine({
  theme,
  label,
  value,
  age,
}: {
  theme: AppTheme
  label: string
  /** null = the machine did not report it; never shown as 0. */
  value: string | null
  age: string
}) {
  return (
    <Text style={{ fontSize: 12, lineHeight: 17, color: theme.text2 }}>
      {`${label}: `}
      <Text
        style={{
          fontWeight: '800',
          color: value == null ? theme.text2 : theme.text,
        }}
      >
        {value ?? 'not reported'}
      </Text>
      {value == null ? '' : age}
    </Text>
  )
}

function Field({
  theme,
  label,
  value,
  onChangeText,
  placeholder,
  min,
  max,
  error,
}: {
  theme: AppTheme
  label: string
  value: string
  onChangeText: (text: string) => void
  placeholder: string
  min: number
  max: number
  error: string | null
}) {
  return (
    <View style={{ gap: 5 }}>
      <Text style={[styles.fieldLabel, { color: theme.text2 }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType="number-pad"
        maxLength={3}
        placeholder={placeholder}
        placeholderTextColor={theme.text3}
        accessibilityLabel={label}
        style={{
          backgroundColor: theme.surfaceInset,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: error ? theme.danger : theme.border,
          borderRadius: radius.md,
          color: theme.text,
          fontSize: 15,
          fontWeight: '700',
          paddingHorizontal: spacing.md,
          paddingVertical: 10,
        }}
      />
      <Text style={{ fontSize: 11, color: theme.text3 }}>{`${min}–${max} allowed`}</Text>
      {error && (
        <Text accessibilityRole="alert" style={{ fontSize: 12, color: theme.danger, fontWeight: '600' }}>
          {error}
        </Text>
      )}
    </View>
  )
}

function Checkbox({
  checked,
  label,
  onChange,
}: {
  checked: boolean
  label: string
  onChange: (next: boolean) => void
}) {
  const { theme } = useTheme()
  return (
    <Pressable
      onPress={() => onChange(!checked)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      hitSlop={6}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 2 }}
    >
      <View
        style={{
          width: 21,
          height: 21,
          borderRadius: 6,
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderColor: checked ? theme.accent : theme.borderStrong,
          backgroundColor: checked ? theme.accent : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked && <CheckCircleIcon size={13} color={theme.accentContrast} />}
      </View>
      <Text style={{ fontSize: 13, fontWeight: '600', color: theme.text, flexShrink: 1 }}>{label}</Text>
    </Pressable>
  )
}

function AckLine({ theme, text, rejected }: { theme: AppTheme; text: string; rejected: boolean }) {
  return (
    <Text
      style={{
        fontSize: 12,
        lineHeight: 17,
        fontWeight: rejected ? '700' : '500',
        color: rejected ? theme.danger : theme.text2,
      }}
    >
      {text}
    </Text>
  )
}

function Notice({ tone, text }: { tone: 'warning' | 'danger'; text: string }) {
  const { theme } = useTheme()
  return (
    <View
      accessibilityRole="alert"
      style={{
        flexDirection: 'row',
        gap: 8,
        alignItems: 'flex-start',
        backgroundColor: tone === 'danger' ? theme.dangerBg : theme.warningBg,
        borderRadius: radius.md,
        padding: spacing.md,
      }}
    >
      <WarningIcon size={15} color={tone === 'danger' ? theme.danger : theme.warning} />
      <Text style={{ flex: 1, fontSize: 12, lineHeight: 17, color: theme.text }}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  fieldLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.4 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth },
})
