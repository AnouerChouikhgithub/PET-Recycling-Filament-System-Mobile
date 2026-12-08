import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'

import type { RootStackParamList } from '../lib/navigation'
import { useMachine } from '../contexts/MachineContext'
import { useTheme } from '../contexts/ThemeContext'
import { useToast } from '../contexts/ToastContext'
import { timeAgo } from '../lib/format'
import { commandDeliveryMessage } from '../lib/commandDelivery'
import { describeFault, hasSensorFault } from '../lib/machineHonesty'
import { realtimeService } from '../realtime/realtimeService'
import { MachineControlsSection } from '../components/MachineControls'
import type { MachineCommandResult } from '../data/api'
import { radius, spacing } from '../theme/tokens'
import { Sparkline } from '../components/charts'
import {
  AppButton,
  Badge,
  ButtonContent,
  Card,
  CardHead,
  Sheet,
  StateBlock,
} from '../components/ui'
import {
  ActivityIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  CpuIcon,
  FanIcon,
  PauseIcon,
  PlayIcon,
  SparklesIcon,
  SpoolerIcon,
  ThermometerIcon,
  WarningIcon,
} from '../components/icons'

export function MachinePage() {
  const { theme } = useTheme()
  const { machine, sensors, subsystems, telemetry, currentSession, realtimeMode, loading, error, refresh, pauseSession, resumeSession, stopSession, sendCommand } = useMachine()
  const toast = useToast()
  const insets = useSafeAreaInsets()
  // Tab screens get their own navigator; pushing AgentChat bubbles to the stack.
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()

  const [confirmStop, setConfirmStop] = useState(false)
  const [busy, setBusy] = useState(false)

  const disconnected = !machine.connected
  /* The device's own fault code, named by the backend's single code table. */
  const fault = describeFault(telemetry)
  const showFault =
    machine.status === 'error' ||
    fault.state === 'reported' ||
    fault.state === 'unknown' ||
    (fault.state === 'not_reported' && hasSensorFault(telemetry))

  const run = async (action: () => Promise<MachineCommandResult>) => {
    setBusy(true)
    try {
      const result = await action()
      toast.push(
        result.accepted ? 'success' : 'error',
        result.accepted ? 'Command accepted' : 'Command rejected',
        commandDeliveryMessage(result),
      )
    } catch (err) {
      toast.push('error', 'Command rejected', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (error && sensors.length === 0) {
    return (
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: insets.bottom + spacing.xxl,
          gap: spacing.lg,
        }}
      >
        <Card>
          <StateBlock
            kind="offline"
            title="Backend unreachable"
            text={error}
            action="Retry"
            onAction={refresh}
          />
        </Card>
      </ScrollView>
    )
  }

  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.md,
        paddingBottom: insets.bottom + spacing.xxl,
        gap: spacing.lg,
      }}
      showsVerticalScrollIndicator={false}
    >
      {/* AI assistant entry — read-only, never a machine command */}
      <Pressable
        onPress={() => navigation.navigate('AgentChat')}
        accessibilityRole="button"
        accessibilityLabel="Open the AI assistant"
        style={({ pressed }) => [
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            backgroundColor: theme.surface,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.border,
            borderRadius: radius.md,
            padding: spacing.md,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <View
          style={{
            width: 38,
            height: 38,
            borderRadius: radius.md,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: theme.accentSoft,
          }}
        >
          <SparklesIcon size={18} color={theme.accentStrong} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 13.5, fontWeight: '800', color: theme.text }}>
            Ask the AI assistant
          </Text>
          <Text style={{ fontSize: 12, color: theme.text2 }}>
            Read-only · look up telemetry, events and fault codes
          </Text>
        </View>
        <ChevronRightIcon size={17} color={theme.text3} />
      </Pressable>

      {/* Connection banner (replaces the old demo banner) */}
      <View
        style={{
          flexDirection: 'row',
          gap: 10,
          backgroundColor: disconnected ? theme.dangerBg : theme.accentSoft,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: disconnected ? theme.border : theme.accentBorder,
          borderRadius: radius.md,
          padding: spacing.md,
        }}
      >
        {disconnected ? <WarningIcon size={17} color={theme.danger} /> : <ActivityIcon size={17} color={theme.accentStrong} />}
        <Text style={{ flex: 1, fontSize: 12, lineHeight: 18, color: theme.text }}>
          {disconnected ? (
            <Text>
              <Text style={{ fontWeight: '800' }}>Machine offline. </Text>
              Commands are disabled until it reports again via the backend.
            </Text>
          ) : (
            <Text>
              <Text style={{ fontWeight: '800' }}>Connected via 3awedlou backend. </Text>
              {realtimeMode === 'polling'
                ? `Data refreshes every ${Math.round(realtimeService.refreshMs / 1000)} s while this screen is open.`
                : 'Live stream active.'}
            </Text>
          )}
        </Text>
      </View>

      {disconnected ? (
        <Card>
          <StateBlock
            kind="offline"
            title="Machine offline"
            text={
              machine.deviceName !== '—'
                ? `“${machine.deviceName}” has not reported recently. Stale sensor readings are marked unavailable.`
                : 'No machine data available.'
            }
            action={loading ? undefined : 'Refresh'}
            onAction={refresh}
          />
        </Card>
      ) : (
        <>
          {/* Fault — only what the device itself reported */}
          {showFault && (
            <Card>
              <CardHead
                icon={<WarningIcon size={15} color={theme.warning} />}
                title={fault.state === 'reported' ? `Fault: ${fault.title} (code ${fault.code})` : 'Fault'}
                action={<Badge tone="warning">Device report</Badge>}
              />
              <View style={{ padding: spacing.lg, paddingTop: 10, gap: 7 }}>
                {fault.state === 'reported' ? (
                  <Text style={{ fontSize: 12.5, lineHeight: 18, color: theme.text }}>
                    <Text style={{ fontWeight: '800' }}>{`${fault.title} · code ${fault.code}. `}</Text>
                    {fault.meaning}
                  </Text>
                ) : fault.state === 'none' ? (
                  <>
                    <Text style={{ fontSize: 12.5, lineHeight: 18, color: theme.text, fontWeight: '800' }}>
                      Fault code 0 — no fault reported.
                    </Text>
                    <Text style={{ fontSize: 12, lineHeight: 18, color: theme.text2 }}>
                      The machine reports an error status, but its own fault code is 0 (no fault).
                      The two disagree, so this app cannot name a cause: treat the error as unexplained.
                    </Text>
                  </>
                ) : fault.state === 'unknown' ? (
                  <>
                    <Text style={{ fontSize: 12.5, lineHeight: 18, color: theme.text, fontWeight: '800' }}>
                      {`Fault code ${fault.code}.`}
                    </Text>
                    <Text style={{ fontSize: 12, lineHeight: 18, color: theme.text2 }}>{fault.meaning}</Text>
                  </>
                ) : (
                  <>
                    <Text style={{ fontSize: 12.5, lineHeight: 18, color: theme.text, fontWeight: '800' }}>
                      {`${fault.title}.`}
                    </Text>
                    <Text style={{ fontSize: 12, lineHeight: 18, color: theme.text2 }}>{fault.meaning}</Text>
                  </>
                )}
                {fault.actions.length > 0 && (
                  <View style={{ gap: 4, marginTop: 2 }}>
                    {fault.actions.map((action) => (
                      <Text key={action} style={{ fontSize: 12, lineHeight: 17, color: theme.text2 }}>
                        {`• ${action}`}
                      </Text>
                    ))}
                  </View>
                )}
                <Text style={{ fontSize: 12, lineHeight: 17, color: theme.text2 }}>
                  Clearing: not available from this app — the backend has no clear command, so the
                  latch stays until it opens on the device side.
                </Text>
              </View>
            </Card>
          )}

          {/* Sensors — real telemetry */}
          <Card>
            <CardHead
              icon={<ActivityIcon size={15} color={theme.text3} />}
              title="Latest sensor readings"
              action={
                <Badge tone="success">
                  {telemetry ? `Reported ${timeAgo(telemetry.recordedAt)}` : 'Awaiting data'}
                </Badge>
              }
            />
            <View style={{ marginTop: 4 }}>
              {sensors.map((s, idx) => {
                const noData = s.value == null
                const unsupported = !s.supported
                return (
                  <View
                    key={s.id}
                    style={[
                      styles.sensorRow,
                      idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <SensorGlyph id={s.id} color={theme.text3} />
                        <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: theme.text, flexShrink: 1 }}>
                          {s.label}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 11, color: theme.text3, fontWeight: '600', marginTop: 3 }}>
                        {s.note ?? (s.target == null ? 'Target not reported' : `Target ${s.target} ${s.unit}`)}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Badge
                        tone={
                          unsupported || noData
                            ? s.statusTone ?? 'neutral'
                            : s.statusTone ?? (s.status === 'nominal' ? 'success' : s.status === 'warning' ? 'warning' : 'danger')
                        }
                      >
                        {unsupported
                          ? 'Not reported'
                          : s.statusLabel ?? (noData ? '—' : s.status === 'nominal' ? 'Nominal' : s.status === 'warning' ? 'Off-target' : 'Critical')}
                      </Badge>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                        {!noData && !unsupported && <Sparkline data={s.history} status={s.status} />}
                        <Text style={{ fontSize: 15, fontWeight: '800', color: theme.text, textAlign: 'right', maxWidth: 190 }}>
                          {unsupported
                            ? '—'
                            : s.valueText ?? (s.value == null ? 'Not reported' : s.value.toFixed(s.decimals ?? 0))}
                          {!unsupported && s.value != null && !s.valueText && (
                            <Text style={{ fontSize: 10.5, color: theme.text3, fontWeight: '700' }}> {s.unit}</Text>
                          )}
                        </Text>
                      </View>
                    </View>
                  </View>
                )
              })}
            </View>
          </Card>

          {/* Subsystems */}
          <Card>
            <CardHead icon={<CpuIcon size={15} color={theme.text3} />} title="Subsystem status" />
            <View style={styles.subGrid}>
              {subsystems.map((sub) => {
                const on = sub.state === 'on'
                const known = sub.state !== 'unknown'
                return (
                  <View
                    key={sub.key}
                    style={[
                      styles.subCard,
                      { backgroundColor: theme.surface2, borderColor: theme.border },
                    ]}
                  >
                    <View
                      style={[
                        styles.subIcon,
                        { backgroundColor: theme.surface, borderColor: theme.border },
                      ]}
                    >
                      <SubsystemGlyph id={sub.key} color={on ? theme.accentStrong : theme.text3} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: '800', color: theme.text }}>
                        {sub.label}
                      </Text>
                      <Text numberOfLines={1} style={{ fontSize: 11, color: theme.text2 }}>
                        {sub.detail}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: sub.state === 'fault' ? theme.danger : !sub.supported || known ? theme.text3 : theme.warning }}>
                      {!sub.supported
                        ? 'Unsupported'
                        : sub.stateLabel ?? (on ? 'On' : sub.state === 'fault' ? 'Fault' : known ? 'Off' : 'Unknown')}
                    </Text>
                  </View>
                )
              })}
            </View>
          </Card>

          {/* Hardware controls — three cards, each with its own Apply */}
          <MachineControlsSection />

          {/* Session control — guarded commands */}
          <Card>
            <CardHead
              icon={<PlayIcon size={15} color={theme.text3} />}
              title="Session control"
              action={
                <Badge tone={machine.status === 'paused' ? 'warning' : machine.status === 'extruding' ? 'accent' : 'neutral'} dot>
                  {machine.status === 'extruding'
                    ? 'Extruding'
                    : machine.status === 'heating'
                      ? 'Heating'
                      : machine.status === 'paused'
                        ? 'Paused'
                        : machine.status === 'offline'
                          ? 'Offline'
                          : 'Idle'}
                </Badge>
              }
            />
            <View style={{ padding: spacing.lg, gap: spacing.md }}>
              {currentSession ? (
                <>
                  <Text style={{ fontSize: 12.5, color: theme.text2, lineHeight: 18 }}>
                    Session started {timeAgo(currentSession.startedAt)}
                    {currentSession.materialInput != null
                      ? ` · ${Math.round(currentSession.materialInput)} g PET loaded`
                      : ''}
                    . Commands are validated by the backend before reaching the machine.
                  </Text>
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    {machine.status === 'paused' ? (
                      <AppButton variant="success" style={{ flex: 1 }} disabled={busy} onPress={() => void run(resumeSession)}>
                        <ButtonContent icon={<PlayIcon size={16} color={theme.success} />} label="Resume" color={theme.success} />
                      </AppButton>
                    ) : (
                      <AppButton variant="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => void run(pauseSession)}>
                        <ButtonContent icon={<PauseIcon size={16} color={theme.text} />} label="Pause" color={theme.text} />
                      </AppButton>
                    )}
                    <AppButton variant="danger" style={{ flex: 1 }} disabled={busy} onPress={() => setConfirmStop(true)}>
                      Stop
                    </AppButton>
                  </View>
                </>
              ) : (
                <>
                  <Text style={{ fontSize: 12.5, color: theme.text2, lineHeight: 18 }}>
                    No active session is reported. Commands are validated by the backend; broker
                    acceptance does not confirm that the machine physically executed them.
                  </Text>
                  <AppButton
                    variant="secondary"
                    disabled={busy}
                    onPress={() => void run(() => sendCommand('start'))}
                  >
                    <ButtonContent icon={<PlayIcon size={16} color={theme.text} />} label="Send start command" color={theme.text} />
                  </AppButton>
                </>
              )}
            </View>
          </Card>
        </>
      )}

      {/* Stop confirmation */}
      <Sheet
        open={confirmStop}
        onClose={() => setConfirmStop(false)}
        title="Stop this session?"
        subtitle="The backend may accept or queue the command; physical execution is not guaranteed."
        actions={
          <>
            <AppButton variant="secondary" style={{ flex: 1 }} onPress={() => setConfirmStop(false)}>
              Keep running
            </AppButton>
            <AppButton
              variant="danger"
              style={{ flex: 1 }}
              disabled={busy}
              onPress={() => {
                setConfirmStop(false)
                void run(stopSession)
              }}
            >
              Stop session
            </AppButton>
          </>
        }
      >
        <View
          style={{
            flexDirection: 'row',
            gap: 10,
            backgroundColor: theme.surface2,
            borderRadius: radius.md,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.border,
            padding: spacing.md,
          }}
        >
          <CheckCircleIcon size={16} color={theme.text3} />
          <Text style={{ flex: 1, fontSize: 12, lineHeight: 18, color: theme.text2 }}>
            The backend can accept or queue the stop command. Check fresh telemetry to confirm
            whether the machine changed state; physical completion is not guaranteed.
          </Text>
        </View>
      </Sheet>
    </ScrollView>
  )
}

function SensorGlyph({ id, color }: { id: string; color: string }) {
  switch (id) {
    case 'temp':
      return <ThermometerIcon size={15} color={color} />
    case 'motor':
      return <CpuIcon size={15} color={color} />
    case 'fan':
      return <FanIcon size={15} color={color} />
    default:
      return <ActivityIcon size={15} color={color} />
  }
}

function SubsystemGlyph({ id, color }: { id: string; color: string }) {
  switch (id) {
    case 'heater':
      return <ThermometerIcon size={16} color={color} />
    case 'motor':
      return <CpuIcon size={16} color={color} />
    case 'cooling':
      return <FanIcon size={16} color={color} />
    default:
      return <SpoolerIcon size={16} color={color} />
  }
}

const styles = StyleSheet.create({
  sensorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
  },
  subGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    padding: spacing.lg,
    paddingTop: 10,
  },
  subCard: {
    flexBasis: '47.5%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    backgroundColor: 'transparent',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  subIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
})
