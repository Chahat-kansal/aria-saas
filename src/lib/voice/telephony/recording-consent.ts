/**
 * VOICE-1 PHASE 4 — CALL RECORDING IS OFF, AND STAYS OFF UNTIL THE FOUNDER CONFIRMS IT IS LEGAL.
 *
 * Australian call-recording consent law differs by state and was NOT researched (voice_providers.md:
 * "UNVERIFIED — needs legal review before the feature ships"). Neither Plivo nor Twilio offers a
 * turnkey AU consent feature; consent would be an announcement Aria plays before recording starts.
 *
 * This is a CODE CONSTANT on purpose, not an env var or a settings toggle: flipping it is a
 * reviewed commit with the legal advice cited in the message, never a dashboard click. While it is
 * false, no Plivo XML this codebase emits contains <Record> (asserted by plivo.test.ts), and the
 * settings card shows the consent switch disabled with the reason below.
 *
 * Recorded in docs/aria/RUN-VOICE-1.md as a founder decision.
 */
export const RECORDING_LEGAL_CONFIRMED: boolean = false

export const RECORDING_BLOCKED_REASON =
  'Call recording is off. Australian state recording-consent rules have not been reviewed yet, so the switch stays disabled until that legal check is done.'

/** The single question every call path asks. False while RECORDING_LEGAL_CONFIRMED is false. */
export function recordingAllowed(): boolean {
  return RECORDING_LEGAL_CONFIRMED === true
}
