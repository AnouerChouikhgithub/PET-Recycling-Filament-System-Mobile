/**
 * Render tests for the three control cards.
 *
 * The context is mocked so the apply handlers can be inspected exactly. These
 * tests pin the contract: the fan checkbox selects ONE or TWO inputs (one input
 * → `setFan`, two → `setFanA` + `setFanB`), APPLY sends the value only (never
 * heaterOn / motorOn), an invalid value is refused before any request, and the
 * applied value and the device ack are both stated.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

import { MachineControlsSection } from '../components/MachineControls'
import { ThemeProvider } from '../contexts/ThemeContext'
import type { MachineControls } from '../data/api'

jest.mock('../lib/storage', () => ({
  storage: { getString: () => new Promise<string | null>(() => {}), setString: jest.fn() },
}))

const mockPush = jest.fn<(severity: string, title: string, message?: string) => void>()
const mockSave = jest.fn<(patch: Record<string, unknown>) => Promise<MachineControls>>()

const sample: MachineControls = {
  fanOn: true,
  motorOn: true,
  heaterOn: false,
  targetTemperatureC: 245,
  fanLinked: true,
  fanPercent: 60,
  fanAPercent: null,
  fanBPercent: null,
  motorSpeed: 40,
  motorSteps: null,
  updatedAt: new Date().toISOString(),
  applied: {
    machineStatus: 'idle',
    fanPercent: 100,
    fanAPercent: null,
    fanBPercent: null,
    motorPercent: 40,
    temperatureC: 26,
    targetTemperatureC: 245,
    heaterOn: false,
    motorOn: true,
    fanOn: true,
    sampledAt: new Date().toISOString(),
  },
  acks: {
    setFan: {
      command: 'setFan',
      value: 60,
      state: 'accepted',
      sentAt: new Date().toISOString(),
      acknowledgedAt: new Date().toISOString(),
    },
  },
  dispatch: null,
}

const mockMachine = {
  controls: sample as MachineControls | null,
  controlsSaving: false,
  controlsError: null as string | null,
  saveControls: mockSave,
  telemetry: null,
}

jest.mock('../contexts/MachineContext', () => ({
  useMachine: () => mockMachine,
}))

jest.mock('../contexts/ToastContext', () => ({
  useToast: () => ({ toasts: [], push: mockPush, dismiss: jest.fn() }),
}))

function renderCards() {
  return render(
    <ThemeProvider>
      <MachineControlsSection />
    </ThemeProvider>,
  )
}

beforeEach(() => {
  mockMachine.controls = sample
  mockMachine.controlsError = null
  mockSave.mockReset()
  mockPush.mockReset()
  mockSave.mockResolvedValue(sample)
})

describe('Cooling fans card', () => {
  it('shows one input while the checkbox is checked', () => {
    renderCards()
    expect(screen.getByLabelText('Speed applies to both fans').props.accessibilityState.checked).toBe(true)
    expect(screen.getByLabelText('Fan speed (%)')).toBeTruthy()
    expect(screen.queryByLabelText('Fan A (%)')).toBeNull()
    expect(screen.queryByLabelText('Fan B (%)')).toBeNull()
  })

  it('shows two inputs when the checkbox is unchecked', () => {
    renderCards()
    fireEvent.press(screen.getByLabelText('Speed applies to both fans'))

    expect(screen.getByLabelText('Fan A (%)')).toBeTruthy()
    expect(screen.getByLabelText('Fan B (%)')).toBeTruthy()
    expect(screen.queryByLabelText('Fan speed (%)')).toBeNull()
    expect(screen.getByLabelText('Speed applies to both fans').props.accessibilityState.checked).toBe(false)
  })

  it('applies one speed to both fans with no separate fan fields', async () => {
    renderCards()
    fireEvent.changeText(screen.getByLabelText('Fan speed (%)'), '55')
    fireEvent.press(screen.getByText('Apply fan speed'))

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith({ fanLinked: true, fanPercent: 55 }))
  })

  it('applies two speeds with fanLinked false', async () => {
    renderCards()
    fireEvent.press(screen.getByLabelText('Speed applies to both fans'))
    fireEvent.changeText(screen.getByLabelText('Fan A (%)'), '30')
    fireEvent.changeText(screen.getByLabelText('Fan B (%)'), '80')
    fireEvent.press(screen.getByText('Apply fan speed'))

    await waitFor(() =>
      expect(mockSave).toHaveBeenCalledWith({ fanLinked: false, fanAPercent: 30, fanBPercent: 80 }),
    )
  })

  it('refuses a fan value above 100 % before any request', () => {
    renderCards()
    fireEvent.changeText(screen.getByLabelText('Fan speed (%)'), '150')
    fireEvent.press(screen.getByText('Apply fan speed'))

    expect(screen.getByText(/between 0 and 100/)).toBeTruthy()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it('marks an edited value as not applied until Apply is pressed', () => {
    renderCards()
    fireEvent.changeText(screen.getByLabelText('Fan speed (%)'), '70')

    expect(screen.getByText(/Edited — not applied/)).toBeTruthy()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it('states the commanded duty and the device ack with its age', () => {
    renderCards()
    expect(screen.getByText(/Commanded duty at the Mega/)).toBeTruthy()
    expect(screen.getByText(/100 %/)).toBeTruthy()
    expect(screen.getByText(/setFan 60 accepted/)).toBeTruthy()
    expect(screen.getByText(/no tachometer/)).toBeTruthy()
  })
})

describe('Stepper motor card', () => {
  it('applies a speed only — it never resumes the motor', async () => {
    renderCards()
    fireEvent.changeText(screen.getByLabelText('Speed (% of full rate)'), '35')
    fireEvent.press(screen.getByText('Apply stepper speed'))

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith({ motorSpeed: 35 }))
    expect(mockSave.mock.calls[0][0]).not.toHaveProperty('motorOn')
  })

  it('refuses 0 % — the firmware has no commandable zero speed', () => {
    renderCards()
    fireEvent.changeText(screen.getByLabelText('Speed (% of full rate)'), '0')
    fireEvent.press(screen.getByText('Apply stepper speed'))

    expect(screen.getByText(/between 1 and 100/)).toBeTruthy()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it('calls the value commanded, never a measured speed', () => {
    renderCards()
    expect(screen.getByText(/Commanded rate at the Mega/)).toBeTruthy()
    expect(screen.getByText(/not a measured speed/)).toBeTruthy()
  })
})

describe('Temperature target card', () => {
  it('applies the setpoint only — it never starts the heater', async () => {
    renderCards()
    fireEvent.changeText(screen.getByLabelText('Target (°C)'), '215')
    fireEvent.press(screen.getByText('Apply temperature target'))

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith({ targetTemperatureC: 215 }))
    expect(mockSave.mock.calls[0][0]).not.toHaveProperty('heaterOn')
    expect(screen.getByText(/does not switch the heater on/)).toBeTruthy()
  })

  it('refuses a target outside 20–260 °C', () => {
    renderCards()
    fireEvent.changeText(screen.getByLabelText('Target (°C)'), '300')
    fireEvent.press(screen.getByText('Apply temperature target'))

    expect(screen.getByText(/between 20 and 260/)).toBeTruthy()
    expect(mockSave).not.toHaveBeenCalled()
  })
})
