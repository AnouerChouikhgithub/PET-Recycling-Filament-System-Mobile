import type { MachineCommandResult } from '../data/api'

/**
 * Broker acceptance is never presented as proof of physical execution, and a
 * rejected command is never presented as accepted. The copy uses only fields the
 * backend really returns: `accepted`, `delivery`, `deviceAcknowledged` — the
 * same three states the web app shows.
 */
export function commandDeliveryMessage(
  result: Pick<MachineCommandResult, 'accepted' | 'delivery' | 'deviceAcknowledged'>,
): string {
  if (!result.accepted) {
    return 'The backend rejected this command, so nothing was sent to the machine. Check the machine state and try again.'
  }
  if (result.delivery === 'buffered_not_sent') {
    return 'The command was queued locally but was not sent to the machine. It will not take effect until broker delivery is enabled.'
  }
  if (result.deviceAcknowledged) {
    return 'The device acknowledged the command. Confirm the resulting state from fresh telemetry.'
  }
  return 'The broker accepted the command. Physical execution must be confirmed from fresh telemetry.'
}
