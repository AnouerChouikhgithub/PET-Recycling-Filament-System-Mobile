/**
 * Regression test for the LogBox error seen on the Android emulator
 * (2026-12-11): "Text strings must be rendered within a <Text> component."
 *
 * `Mark all {count} notifications as read` passes an ARRAY of strings as the
 * AppButton label. The button used to wrap only `typeof children === 'string'`,
 * so the array reached the Pressable as raw text and React Native raised a
 * console error that covered the Profile screen.
 */
import { describe, expect, it, jest } from '@jest/globals'
import { render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'

import { AppButton } from '../components/ui'
import { ThemeProvider } from '../contexts/ThemeContext'

jest.mock('../lib/storage', () => ({
  storage: { getString: () => new Promise<string | null>(() => {}), setString: jest.fn() },
}))

describe('AppButton label', () => {
  it('joins several text children into one Text node', () => {
    const unread = 3
    render(
      <ThemeProvider>
        <AppButton variant="ghost" size="sm">
          Mark all {unread} notifications as read
        </AppButton>
      </ThemeProvider>,
    )

    expect(screen.getByText('Mark all 3 notifications as read')).toBeTruthy()
  })

  it('keeps a single string label working', () => {
    render(
      <ThemeProvider>
        <AppButton>Refresh from backend</AppButton>
      </ThemeProvider>,
    )

    expect(screen.getByText('Refresh from backend')).toBeTruthy()
  })

  it('still renders element children unchanged', () => {
    render(
      <ThemeProvider>
        <AppButton>
          <Text>Icon label</Text>
        </AppButton>
      </ThemeProvider>,
    )

    expect(screen.getByText('Icon label')).toBeTruthy()
  })
})
